import { Directory, File } from 'expo-file-system';
import type { AppError, VideoServer } from '@/types';
import { fetchSkipTimesCached } from './aniskip';
import { SourceError, isCancelled } from '@/utils/errors';
import { withAuthRetry } from '@/utils/retry';
import { logger } from '@/utils/logger';
import { orderServers } from '@/utils/serverOrder';
import type { FolderRecord } from '@/utils/downloadQueue';
import { useSettingsStore } from '@/stores/settingsStore';
import { source } from './source';
import { canResumeFolder, markerFor } from './downloadResume';
import {
  buildLocalPlaylist,
  parseMediaPlaylist,
  sequenceIv,
  type HlsMediaPlaylist,
  type HlsSegment,
} from './hls';
import {
  FORMAT_MARKER,
  META_FILE,
  PLAYLIST_FILE,
  deleteEpisodeDownload,
  episodeDir,
  segmentFileName,
} from './downloadPaths';
import {
  downloadInit,
  downloadSegment,
  fetchBytes,
  fetchText,
  type SegmentStats,
} from './downloadTransfer';

// OkHttp, behind expo-file-system, allows 5 requests per host
const MAX_WORKERS = 5;

export interface EpisodeTarget {
  slug: string;
  number: string;
  /** Server language. Without one, the first server is used and the folder is "default". */
  language?: string | null;
  /** Carried into the folder record; the index is what usually holds them. */
  title?: string;
  image?: string;
}

interface EpisodeDownloadProgress {
  segmentsDone: number;
  segmentsTotal: number;
  bytesDone: number;
}

interface EpisodeDownloadResult {
  playlistUri: string;
  bytes: number;
  segmentsTotal: number;
}

async function pickStream(
  target: EpisodeTarget,
  signal: AbortSignal,
): Promise<{
  stream: { url: string; headers: Record<string, string> };
  playlist: HlsMediaPlaylist;
  server: VideoServer;
}> {
  // Downloads go through the same ladder as playback: one refused request must
  // not turn a download into an error
  const servers = await withAuthRetry(
    () => source.getEpisodeServers(target.slug, target.number, { signal }),
    { signal, tag: 'download' },
  );
  if (servers.length === 0) throw new SourceError('No hay servidor disponible', 'VIDEO_ERROR');
  // The user's preferred server jumps the queue so a dead default never costs
  // its timeout; the rest keep the site's order for the fallback ladder
  const ordered = orderServers(servers, useSettingsStore.getState().preferredServer);
  // A requested language is not negotiable: downloading another audio track
  // under that label would be a silent lie to the user. Without one, every
  // server is a candidate in the order the site lists them.
  const candidates =
    target.language != null ? ordered.filter((s) => s.language === target.language) : ordered;
  if (candidates.length === 0) {
    throw new SourceError(`No hay servidor en ${target.language} para este episodio`, 'VIDEO_ERROR');
  }

  // One dead server must not kill the download while another of the same
  // language survives: each candidate gets a full resolve-and-parse before
  // the next one is tried
  let lastError: unknown = new SourceError('No se pudo resolver el stream', 'VIDEO_ERROR');
  for (const server of candidates) {
    try {
      const resolved = await withAuthRetry(
        () => source.resolveStreamUrl(server.url, { signal }),
        { signal, tag: 'download' },
      );
      if (resolved == null) throw new SourceError('No se pudo resolver el stream', 'VIDEO_ERROR');
      const headers = resolved.headers ?? {};
      logger.info('download', `Resolving playlist for ${target.slug} ep ${target.number}`);
      const body = await fetchText(resolved.url, headers, signal);
      const playlist = parseMediaPlaylist(body, resolved.url);
      if (playlist.segments.length === 0) {
        throw new SourceError('El playlist no tiene segmentos', 'VIDEO_ERROR');
      }
      return { stream: { url: resolved.url, headers }, playlist, server };
    } catch (error) {
      if (isCancelled(error)) throw error;
      lastError = error;
      logger.warn('download', `Server ${server.id} (${server.language}) failed, trying next`, error);
    }
  }
  throw lastError;
}

async function prepareFolder(
  target: EpisodeTarget,
  dir: Directory,
  server: VideoServer,
  resume: boolean,
): Promise<void> {
  // A folder is reused only when the same server wrote it: another source
  // segments the episode differently, and folders from older versions hold
  // segments the downloader used to write decrypted
  const marker = new File(dir, FORMAT_MARKER);
  const markerValue = marker.exists ? await marker.text() : null;
  if (!canResumeFolder(resume, markerValue, markerFor(server))) {
    deleteEpisodeDownload(target.slug, target.number, target.language ?? null);
  }
  dir.create({ intermediates: true, idempotent: true });
  await marker.write(markerFor(server));
}

async function writeFolderRecord(
  target: EpisodeTarget,
  dir: Directory,
  language: string | null,
  signal: AbortSignal,
): Promise<void> {
  // The network is here anyway: capture the skip times now so an episode
  // played offline still offers the skip button. A failed lookup only leaves
  // the field out of the record.
  const skip = await fetchSkipTimesCached(target.slug, target.title ?? '', target.number, { signal }).catch(() => null);
  const record: FolderRecord = {
    slug: target.slug,
    number: target.number,
    title: target.title ?? '',
    image: target.image ?? '',
    language,
    createdAt: Date.now(),
  };
  if (skip != null && (skip.op != null || skip.ed != null)) record.skip = skip;
  await new File(dir, META_FILE).write(JSON.stringify(record));
}

async function fetchKeyFiles(
  segments: HlsSegment[],
  dir: Directory,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<Map<string, string>> {
  // Rotation keys are fetched once even when several segments need them, and
  // land next to the segments so the local playlist can point at them
  const keyRequests = new Map<string, Promise<Uint8Array>>();
  const getKey = (uri: string): Promise<Uint8Array> => {
    let request = keyRequests.get(uri);
    if (request == null) {
      request = fetchBytes(uri, headers, signal).then((bytes) => {
        if (bytes.length !== 16) throw new SourceError('Clave AES-128 inválida', 'VIDEO_ERROR');
        return bytes;
      });
      keyRequests.set(uri, request);
    }
    return request;
  };
  const keyFiles = new Map<string, string>();
  for (const segment of segments) {
    const keyUri = segment.key?.uri;
    if (keyUri == null || keyFiles.has(keyUri)) continue;
    const name = `key_${keyFiles.size}.bin`;
    await new File(dir, name).write(await getKey(keyUri));
    keyFiles.set(keyUri, name);
  }
  return keyFiles;
}

interface WorkerCounters {
  segmentsDone: number;
  bytesDone: number;
}

async function runSegmentWorkers(
  playlist: HlsMediaPlaylist,
  dir: Directory,
  headers: Record<string, string>,
  signal: AbortSignal,
  segmentsTotal: number,
  counters: WorkerCounters,
  onProgress: (progress: EpisodeDownloadProgress) => void,
): Promise<void> {
  let nextIndex = 0;
  let failure: unknown = null;
  const stats: SegmentStats = { count: 0, downloadMs: 0, downloadBytes: 0, writeMs: 0 };
  const worker = async (): Promise<void> => {
    while (failure == null && !signal.aborted) {
      const index = nextIndex++;
      const segment = playlist.segments[index];
      if (segment == null) return;
      // Yields between segments so renders and touches get their turn instead
      // of queueing behind the request loop
      await new Promise((resolve) => setTimeout(resolve, 0));
      try {
        const bytes = await downloadSegment(segment, index, dir, headers, signal, stats);
        counters.segmentsDone += 1;
        counters.bytesDone += bytes;
        onProgress({ segmentsDone: counters.segmentsDone, segmentsTotal, bytesDone: counters.bytesDone });
        // One line per 25 iterations, not per download: a resumed run skips
        // segments and would otherwise stay silent for minutes
        if (index === 0 || index % 25 === 0) {
          logSegmentStats(index, segmentsTotal, counters.segmentsDone, stats);
        }
      } catch (error) {
        failure = error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_WORKERS, playlist.segments.length) }, worker));
  if (failure != null) throw failure;
  if (signal.aborted) throw new SourceError('Descarga cancelada', 'NETWORK_ERROR');
}

function logSegmentStats(index: number, segmentsTotal: number, segmentsDone: number, stats: SegmentStats): void {
  // Which phase is eating the wall clock, and whether the CDN caps the
  // rate per connection (throughput low) or per request (latency high)
  const perSegment = Math.max(1, stats.count);
  const megabytes = stats.downloadBytes / perSegment / 1_048_576;
  const rate = stats.downloadMs > 0 ? (stats.downloadBytes / 1_048_576) / (stats.downloadMs / 1000) : 0;
  logger.debug(
    'download',
    `${index + 1}/${segmentsTotal} (${segmentsDone} written), per segment: network ${Math.round(stats.downloadMs / perSegment)}ms, write ${Math.round(stats.writeMs / perSegment)}ms, ${megabytes.toFixed(2)}MB at ${rate.toFixed(2)}MB/s`,
  );
}

async function writeLocalPlaylist(
  dir: Directory,
  playlist: HlsMediaPlaylist,
  keyFiles: Map<string, string>,
  init: { file: string } | null,
): Promise<File> {
  const localSegments = playlist.segments.map((segment, index) => ({
    duration: segment.duration,
    file: segmentFileName(index, segment.uri),
    // The local playlist renumbers the sequence, so the IV has to be explicit
    keyFile: segment.key != null ? keyFiles.get(segment.key.uri) ?? null : null,
    iv: segment.key != null ? segment.key.iv ?? sequenceIv(segment.sequence) : null,
  }));

  const playlistFile = new File(dir, PLAYLIST_FILE);
  await playlistFile.write(
    buildLocalPlaylist({
      targetDuration: playlist.targetDuration,
      segments: localSegments,
      initFile: init?.file ?? null,
    }),
  );
  return playlistFile;
}

/**
 * Downloads one episode as a self-contained HLS folder: init segment, raw
 * segments and a rewritten playlist pointing at local files and local keys.
 * ExoPlayer then plays the folder offline through `expo-video`.
 */
export async function downloadEpisode(
  target: EpisodeTarget,
  onProgress: (progress: EpisodeDownloadProgress) => void,
  signal: AbortSignal,
  options: { resume?: boolean } = {},
): Promise<EpisodeDownloadResult> {
  const { stream, playlist, server } = await pickStream(target, signal);
  if (playlist.segments.length === 0) {
    throw new SourceError('El playlist no tiene segmentos', 'VIDEO_ERROR');
  }

  // The folder takes the language the caller asked for, which is the same value
  // the entry key is built from. Falling back to another language here left the
  // key, the folder and the delete path pointing at different places.
  const language = target.language ?? null;
  const dir = episodeDir(target.slug, target.number, language);
  await prepareFolder(target, dir, server, options.resume === true);
  await writeFolderRecord(target, dir, language, signal);

  const init = playlist.initSegment != null
    ? await downloadInit(playlist.initSegment, dir, stream.headers, signal)
    : null;

  const segmentsTotal = playlist.segments.length + (init != null ? 1 : 0);
  const counters: WorkerCounters = {
    segmentsDone: init != null ? 1 : 0,
    bytesDone: init?.bytes ?? 0,
  };
  logger.debug(
    'download',
    `${target.slug} ep ${target.number}: ${segmentsTotal} segments queued, ${Math.min(MAX_WORKERS, playlist.segments.length)} workers`,
  );
  onProgress({ segmentsDone: counters.segmentsDone, segmentsTotal, bytesDone: counters.bytesDone });

  const keyFiles = await fetchKeyFiles(playlist.segments, dir, stream.headers, signal);
  await runSegmentWorkers(playlist, dir, stream.headers, signal, segmentsTotal, counters, onProgress);

  const playlistFile = await writeLocalPlaylist(dir, playlist, keyFiles, init);
  logger.info('download', `Saved ${target.slug} ep ${target.number} (${segmentsTotal} segments)`);

  return {
    playlistUri: playlistFile.uri,
    bytes: counters.bytesDone,
    segmentsTotal,
  };
}

export function toDownloadError(error: unknown): AppError {
  if (error instanceof SourceError) return { type: error.type, message: error.message };
  return { type: 'UNKNOWN', message: error instanceof Error ? error.message : 'Error de descarga' };
}
