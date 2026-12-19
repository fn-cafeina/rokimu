import { Directory, File } from "expo-file-system";
import { TIMEOUTS } from "@/config/cache";
import { SourceError } from "@/utils/errors";
import { isRetryable, statusOf } from "@/utils/httpError";
import { backoffDelay } from "@/utils/retry";
import { logger } from "@/utils/logger";
import type { HlsInitSegment, HlsSegment } from "./hls";
import { extensionOf, rangeHeaders, segmentFileName } from "./downloadPaths";

// Segment bytes land on disk as the CDN served them, still encrypted
// One segment is retried on 429/5xx before the worker gives up
const DOWNLOAD_ATTEMPTS = 3;
// A transfer that stops moving is aborted: a dead socket otherwise holds one
// worker forever and, with concurrency 1, the whole queue behind it
const STALL_TIMEOUT_MS = 45_000;

interface RequestGuard {
  signal: AbortSignal;
  /** Restarts the stall timer: called whenever bytes move. */
  touch: () => void;
  release: () => void;
}

/** Ties a per-request abort to the caller signal and to a stall timer. */
function guardRequest(signal: AbortSignal, timeoutMs: number): RequestGuard {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal.aborted) controller.abort();
  else signal.addEventListener("abort", onAbort, { once: true });

  let timer: ReturnType<typeof setTimeout>;
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), timeoutMs);
  };
  touch();

  return {
    signal: controller.signal,
    touch,
    release: () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    },
  };
}

/** A guard abort is a timeout, not a user cancellation, and says so. */
function settleRequestError(error: unknown, signal: AbortSignal): unknown {
  if (signal.aborted) return error;
  if ((error as { name?: string } | null)?.name === "AbortError") {
    return new SourceError("La descarga se quedó sin respuesta", "TIMEOUT");
  }
  return error;
}

export async function downloadTo(
  url: string,
  target: File,
  headers: Record<string, string>,
  signal: AbortSignal,
  range: { length: number; offset: number } | null = null,
): Promise<File> {
  for (let attempt = 0; ; attempt++) {
    const guard = guardRequest(signal, STALL_TIMEOUT_MS);
    try {
      // The native downloader decides where the bytes land: its answer is the
      // only path worth reading back. Trusting the path we asked for raced with
      // a file the native side had already moved or dropped.
      // Native progress fires every 100ms per segment; touching the stall timer
      // at most twice a second keeps the JS side quiet without losing the guard
      let lastTouch = 0;
      const written = await File.downloadFileAsync(url, target, {
        idempotent: true,
        headers: { ...headers, ...rangeHeaders(range) },
        signal: guard.signal,
        onProgress: () => {
          const now = Date.now();
          if (now - lastTouch < 500) return;
          lastTouch = now;
          guard.touch();
        },
      });
      if (!written.exists || written.size === 0) {
        // An empty landing is the CDN dropping the body, not a dead segment
        if (attempt >= DOWNLOAD_ATTEMPTS - 1) throw new SourceError("La descarga quedó vacía", "VIDEO_ERROR");
        const wait = backoffDelay(attempt);
        logger.warn("download", `Empty download, retrying in ${wait}ms (${attempt + 1}/${DOWNLOAD_ATTEMPTS})`);
        await new Promise((resolve) => setTimeout(resolve, wait));
        continue;
      }
      return written;
    } catch (error) {
      const settled = settleRequestError(error, signal);
      const status = statusOf(error);
      // The CDN refuses bursts with 429, and a dropped socket drops one segment:
      // neither is worth losing the whole episode over
      if (!isRetryable(error) || attempt >= DOWNLOAD_ATTEMPTS - 1 || signal.aborted) throw settled;
      const wait = status === 429 ? 2_000 * (attempt + 1) : backoffDelay(attempt);
      const reason = status != null ? `HTTP ${status}` : "Network error";
      logger.warn("download", `${reason} from the CDN, retrying in ${wait}ms (${attempt + 1}/${DOWNLOAD_ATTEMPTS})`);
      await new Promise((resolve) => setTimeout(resolve, wait));
    } finally {
      guard.release();
    }
  }
}

export async function fetchText(url: string, headers: Record<string, string>, signal: AbortSignal): Promise<string> {
  const guard = guardRequest(signal, TIMEOUTS.REQUEST_TIMEOUT);
  try {
    const res = await fetch(url, { headers, signal: guard.signal });
    if (!res.ok) throw new SourceError(`HTTP ${res.status} al descargar el playlist`, "VIDEO_ERROR");
    return await res.text();
  } catch (error) {
    throw settleRequestError(error, signal);
  } finally {
    guard.release();
  }
}

export async function fetchBytes(url: string, headers: Record<string, string>, signal: AbortSignal): Promise<Uint8Array> {
  const guard = guardRequest(signal, TIMEOUTS.REQUEST_TIMEOUT);
  try {
    const res = await fetch(url, { headers, signal: guard.signal });
    if (!res.ok) throw new SourceError(`HTTP ${res.status} al descargar la clave`, "VIDEO_ERROR");
    const buffer = await res.arrayBuffer();
    return new Uint8Array(buffer);
  } catch (error) {
    throw settleRequestError(error, signal);
  } finally {
    guard.release();
  }
}

export async function downloadInit(
  init: HlsInitSegment,
  dir: Directory,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<{ file: string; bytes: number }> {
  const name = `init${extensionOf(init.uri, ".mp4")}`;
  const file = new File(dir, name);
  if (file.exists && file.size > 0) {
    return { file: name, bytes: file.size };
  }
  // The playlist must point at the name on disk, not the one we asked for
  const written = await downloadTo(init.uri, file, headers, signal, init.range);
  return { file: written.name, bytes: written.size };
}

/** Where the download time actually goes, per phase, readable in one log line. */
export interface SegmentStats {
  count: number;
  downloadMs: number;
  downloadBytes: number;
  writeMs: number;
}

export async function downloadSegment(
  segment: HlsSegment,
  index: number,
  dir: Directory,
  headers: Record<string, string>,
  signal: AbortSignal,
  stats: SegmentStats,
): Promise<number> {
  const name = segmentFileName(index, segment.uri);
  const file = new File(dir, name);

  // A file from an interrupted run is kept: resuming skips what is already there
  if (file.exists && file.size > 0) {
    return file.size;
  }

  // Landing in a .part file keeps a half-written segment from ever looking
  // complete to the resume check
  const part = new File(dir, `${name}.part`);
  const downloadStarted = Date.now();
  const written = await downloadTo(segment.uri, part, headers, signal, segment.range);
  stats.downloadMs += Date.now() - downloadStarted;
  stats.downloadBytes += written.size;
  stats.count += 1;

  // Bytes land on disk as the CDN served them: an encrypted segment stays
  // encrypted and the player decrypts it natively at playback time
  const writeStarted = Date.now();
  await written.move(file);
  stats.writeMs += Date.now() - writeStarted;

  return file.size;
}
