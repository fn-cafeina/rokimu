import { gcm } from "@noble/ciphers/aes.js";
import { bytesToUtf8 } from "@noble/ciphers/utils.js";
import { SourceError, isCancelled } from "@/utils/errors";
import { withTimeout } from "@/utils/withTimeout";
import { currentUserAgent } from "@/services/userAgent";
import { ZILLA_FETCH_METADATA, SOURCE_REFERER } from "@/config/source";

interface PlaybackData {
  algorithm: string;
  iv: string;
  payload: string;
  key_parts: string[];
  version: string;
}

interface VideoSource {
  url?: string;
  file?: string;
}

interface DecryptedData {
  sources: VideoSource[];
}

interface StreamResult {
  url: string;
  headers: Record<string, string>;
  contentType?: "hls";
}

function selectIndexes(version: string): [number, number] | null {
  const n = parseInt(version, 10);
  if (isNaN(n) || n < 1 || n > 20) return null;
  return [n, 31 - n];
}

export function selectKeyParts(data: PlaybackData): string[] {
  const idx = selectIndexes(data.version);
  if (!idx) return data.key_parts;
  const [a, b] = idx;
  if (a < 1 || b < 1 || a > data.key_parts.length || b > data.key_parts.length) {
    return data.key_parts;
  }
  const partA = data.key_parts[a - 1];
  const partB = data.key_parts[b - 1];
  const parts: string[] = [];
  if (partA != null) parts.push(partA);
  if (partB != null) parts.push(partB);
  return parts;
}

function b64url(input: string): Uint8Array {
  const binaryStr = atob(input.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return bytes;
}

export function decrypt(data: PlaybackData): string {
  const keyParts = selectKeyParts(data);
  const keyBytes = new Uint8Array(keyParts.reduce((acc, p) => acc + b64url(p).length, 0));
  let offset = 0;
  for (const part of keyParts) {
    const partBytes = b64url(part);
    keyBytes.set(partBytes, offset);
    offset += partBytes.length;
  }

  const iv = b64url(data.iv);
  // The payload is already ciphertext || tag, the shape noble's gcm expects
  const decrypted = gcm(keyBytes, iv).decrypt(b64url(data.payload));
  return bytesToUtf8(decrypted);
}

// --- the Byse proof-of-work hash ---

const TABLE_SIZE = 512;
const TABLE_MASK = TABLE_SIZE - 1;
const TABLE_ROUNDS = 2;
const ROT_MULT = 2654435761;
const MULT_KEY = 2246822519;

const rotl = (value: number, bits: number): number => ((value << bits) | (value >>> (32 - bits))) >>> 0;

/**
 * ChaCha-like quarter round: the mixing core of the custom hash the Byse
 * captcha makes the player solve.
 */
function mix(state: Uint32Array): void {
  state[0] = state[0] + state[1] >>> 0;
  state[3] = rotl(state[3] ^ state[0], 16);
  state[2] = state[2] + state[3] >>> 0;
  state[1] = rotl(state[1] ^ state[2], 12);
  state[0] = state[0] + state[1] >>> 0;
  state[3] = rotl(state[3] ^ state[0], 8);
  state[2] = state[2] + state[3] >>> 0;
  state[1] = rotl(state[1] ^ state[2], 7);
}

/**
 * 256-bit custom hash over the first `len` bytes of `buf`. Every buffer is
 * reused across attempts: this loop is the captcha's hot path and Hermes runs
 * it interpreted, so the attempt loop must allocate nothing.
 */
function digestInto(buf: Uint8Array, len: number, state: Uint32Array, table: Uint32Array, digest: Uint32Array): void {
  state[0] = 1779033703; state[1] = 3144134277; state[2] = 1013904242; state[3] = 2773480762;
  for (let i = 0; i < len; i++) {
    state[0] = state[0] + buf[i] >>> 0;
    state[0] = rotl(state[0], 7);
    mix(state);
  }
  for (let i = 0; i < 8; i++) mix(state);

  for (let i = 0; i < TABLE_SIZE; i++) {
    mix(state);
    table[i] = (state[0] ^ state[2]) >>> 0;
  }
  for (let round = 0; round < TABLE_ROUNDS; round++) {
    for (let s = 0; s < TABLE_SIZE; s++) {
      const j = table[s] & TABLE_MASK;
      let c = table[s] + table[j] >>> 0;
      c = rotl(c, 13);
      c = (c ^ Math.imul(table[(s + 1) & TABLE_MASK], ROT_MULT)) >>> 0;
      table[s] = c;
      state[0] = (state[0] ^ c) >>> 0;
      mix(state);
    }
  }

  const chunk = TABLE_SIZE / 8;
  for (let i = 0; i < 8; i++) {
    mix(state);
    let acc = state[0];
    const base = i * chunk;
    for (let c = 0; c < chunk; c++) {
      const value = table[base + c];
      acc = acc + value >>> 0;
      acc = rotl(acc, 5);
      acc = (acc ^ Math.imul(value, MULT_KEY)) >>> 0;
    }
    digest[i] = (acc ^ state[2]) >>> 0;
  }
}

/** 256-bit custom hash over a string; the digest lands as 8 big-endian words */
export function byseHash(input: string): Uint32Array {
  const buf = new Uint8Array(input.length);
  for (let i = 0; i < input.length; i++) buf[i] = input.charCodeAt(i) & 255;
  const table = new Uint32Array(TABLE_SIZE);
  const digest = new Uint32Array(8);
  digestInto(buf, input.length, new Uint32Array(4), table, digest);
  return digest;
}

function leadingZeroBits(digest: Uint32Array): number {
  let bits = 0;
  for (let i = 0; i < digest.length; i++) {
    const word = digest[i];
    if (word === 0) {
      bits += 32;
      continue;
    }
    return bits + Math.clz32(word);
  }
  return bits;
}

// The nonce is at most 32 hex chars; the ':' plus up to 10 digits fit behind it
const POW_BUF_SIZE = 64;
// Small enough that one batch stays well under a frame on Hermes
const POW_BATCH = 256;

/**
 * The captcha gate: find the counter whose `"<nonce>:<counter>"` digest has
 * `difficulty` leading zero bits. One reusable buffer carries every attempt:
 * the prefix is written once and only the counter digits change, so the hot
 * loop allocates nothing. The deadline keeps a slow CPU from holding a
 * resolution forever.
 */
export async function powSolve(
  nonce: string,
  difficulty: number,
  deadlineMs = 45_000,
  signal?: AbortSignal,
): Promise<string | null> {
  if (difficulty <= 0) return "0";
  if (signal?.aborted) return null;
  const buf = new Uint8Array(POW_BUF_SIZE);
  const nonceLen = Math.min(nonce.length, POW_BUF_SIZE - 12);
  for (let i = 0; i < nonceLen; i++) buf[i] = nonce.charCodeAt(i) & 255;
  buf[nonceLen] = 58; // ':'
  const state = new Uint32Array(4);
  const table = new Uint32Array(TABLE_SIZE);
  const digest = new Uint32Array(8);
  const startedAt = Date.now();
  let counter = 0;
  for (;;) {
    for (let i = 0; i < POW_BATCH; i++) {
      // Decimal digits, least significant first, then reversed in place:
      // the digest walks the string in the order the site prints it
      let rest = counter;
      let end = nonceLen + 1;
      do {
        buf[end++] = 48 + rest % 10;
        rest = (rest / 10) | 0;
      } while (rest > 0);
      for (let a = nonceLen + 1, b = end - 1; a < b; a++, b--) {
        const digit = buf[a];
        buf[a] = buf[b];
        buf[b] = digit;
      }
      digestInto(buf, end, state, table, digest);
      if (leadingZeroBits(digest) >= difficulty) return String(counter);
      counter++;
    }
    if (signal?.aborted || Date.now() - startedAt > deadlineMs) return null;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

// --- hosts ---

interface EmbedOptions {
  signal?: AbortSignal;
  userAgent?: string;
}

/**
 * Every embed request runs under one deadline, body included: a host that accepts
 * the connection and then stops answering must not hold a resolution forever.
 * The label names the host in both messages.
 */
const EMBED_TIMEOUT_MS = 15_000;

async function embedFetch(
  url: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  label: string,
  okStatuses = (status: number) => status >= 200 && status < 300,
): Promise<{ status: number; text: string }> {
  return withTimeout(
    signal,
    EMBED_TIMEOUT_MS,
    async (requestSignal) => {
      const response = await fetch(url, { ...init, signal: requestSignal });
      const text = await response.text();
      if (!okStatuses(response.status)) throw new SourceError(`${label} HTTP ${response.status}`, "VIDEO_ERROR");
      return { status: response.status, text };
    },
    `${label} no respondió`,
  );
}

function readJson(text: string, label: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new SourceError(`${label}: respuesta ilegible`, "PARSER_ERROR");
  }
}

/**
 * Zilla (the site's default "HLS" server): the play page never needs fetching,
 * the playlist path is the play URL's hash, and the segments only ask for the
 * fetch-metadata headers a browser would send. The playlist itself is plain
 * VOD fMP4 with no encryption keys.
 */
export function extractZilla(iframeUrl: string): StreamResult {
  const segments = new URL(iframeUrl).pathname.split("/").filter(Boolean);
  // A play URL is always /play/<hash>: anything else cannot map to a playlist
  if (segments.length < 2) throw new SourceError("URL de Zilla ilegible", "PARSER_ERROR");
  const hash = segments[segments.length - 1] ?? "";
  // The playlist path carries no .m3u8 extension, so the player needs the
  // content type spelled out or it sniffs the body as progressive media
  return {
    url: `https://player.zilla-networks.com/m3u8/${hash}`,
    headers: { ...ZILLA_FETCH_METADATA, "User-Agent": currentUserAgent(), Referer: SOURCE_REFERER },
    contentType: "hls",
  };
}

// The attestation body accepts placeholder values: the gate is the proof of
// work, not the fingerprint itself.
const FINGERPRINT = { token: "x", viewer_id: "y", device_id: "z", confidence: 0.9 };

const jsonHeaders = (ua: string): Record<string, string> => ({
  "Content-Type": "application/json",
  Accept: "application/json",
  "User-Agent": ua,
});

/**
 * Byse embed: a proof-of-work captcha buys a 30-minute token, the playback
 * call answers an encrypted configuration (the same AES-GCM shape the old
 * bridge spoke), and the decrypted sources are plain HLS master playlists.
 * Watch mode only: the embed mode enforces a domain allowlist we do not hold.
 */
async function extractByse(iframeUrl: string, options?: EmbedOptions): Promise<StreamResult> {
  const u = new URL(iframeUrl);
  const code = u.pathname.split("/").filter(Boolean).pop();
  if (code == null || code === "") throw new SourceError("URL de Byse ilegible", "PARSER_ERROR");
  const api = (operation: string) => `${u.origin}/api/videos/${encodeURIComponent(code)}/${operation}`;
  const ua = options?.userAgent ?? currentUserAgent();
  const headers = jsonHeaders(ua);

  for (let attempt = 0; attempt < 2; attempt++) {
    const captchaRes = await embedFetch(
      api("captcha"),
      { method: "POST", headers, body: JSON.stringify({}) },
      options?.signal,
      "Byse captcha",
    );
    const captcha = readJson(captchaRes.text, "Byse captcha");
    const nonce = typeof captcha["pow_nonce"] === "string" ? captcha["pow_nonce"] : "";
    const difficulty = typeof captcha["pow_difficulty"] === "number" ? captcha["pow_difficulty"] : 0;
    const powToken = typeof captcha["pow_token"] === "string" ? captcha["pow_token"] : "";
    if (nonce === "" || powToken === "") throw new SourceError("Byse captcha incompleto", "PARSER_ERROR");

    const solution = await powSolve(nonce, difficulty, undefined, options?.signal);
    if (solution == null) {
      if (options?.signal?.aborted) {
        const cancelled = new Error("Request cancelled");
        cancelled.name = "AbortError";
        throw cancelled;
      }
      throw new SourceError("Byse captcha sin solución a tiempo", "TIMEOUT");
    }

    const verifyRes = await embedFetch(
      api("captcha/verify"),
      { method: "POST", headers, body: JSON.stringify({ pow_token: powToken, solution, fingerprint: FINGERPRINT }) },
      options?.signal,
      "Byse verify",
    );
    const verified = readJson(verifyRes.text, "Byse verify");
    const captchaToken = typeof verified["token"] === "string" ? verified["token"] : "";
    if (verified["status"] !== "ok" || captchaToken === "") {
      throw new SourceError("Byse rechazó el captcha", "VIDEO_ERROR");
    }

    const playbackRes = await embedFetch(
      api("playback"),
      {
        method: "POST",
        headers: { ...headers, "X-Captcha-Token": captchaToken },
        body: JSON.stringify({ fingerprint: FINGERPRINT }),
      },
      options?.signal,
      "Byse playback",
      (status) => status === 200 || status === 428,
    );
    if (playbackRes.status === 428) continue; // token spent: buy another one

    const config = readJson(playbackRes.text, "Byse playback");
    const raw = config["playback"];
    if (raw == null || typeof raw !== "object") throw new SourceError("No playback data from Byse API", "PARSER_ERROR");

    let decrypted: DecryptedData;
    try {
      decrypted = JSON.parse(decrypt(raw as PlaybackData)) as DecryptedData;
    } catch (e: unknown) {
      if (e instanceof SourceError || isCancelled(e)) throw e;
      throw new SourceError("Byse payload unreadable", "PARSER_ERROR");
    }
    if (decrypted.sources.length === 0) throw new SourceError("No sources in decrypted Byse data", "PARSER_ERROR");

    const allStreams: MasterVariant[] = [];
    for (const src of decrypted.sources) {
      const su = src.url ?? src.file;
      if (su == null || su.length === 0) continue;
      const master = await embedFetch(
        su,
        { headers: { "User-Agent": ua, Accept: "*/*" } },
        options?.signal,
        "Master playlist",
      );
      allStreams.push(...parseMaster(master.text, su));
    }

    const best = bestStream(allStreams);
    if (!best) throw new SourceError("No master variant in Byse sources", "PARSER_ERROR");

    return { url: best.url, headers: { "User-Agent": ua, Accept: "*/*" }, contentType: "hls" };
  }

  throw new SourceError("Byse playback rechazado tras el captcha", "VIDEO_ERROR");
}

// --- playlist helpers ---

interface MasterVariant {
  quality: string;
  height: number;
  bandwidth: number;
  url: string;
}

export function parseMaster(body: string, baseUrl: string): MasterVariant[] {
  const result: MasterVariant[] = [];
  let info: { height: number; bw: number } | null = null;
  for (const line of body.split("\n")) {
    const t = line.trim();
    if (t.startsWith("#EXT-X-STREAM-INF:")) {
      const h = t.match(/RESOLUTION=(\d+)x(\d+)/);
      const b = t.match(/BANDWIDTH=(\d+)/);
      const height = h?.[2];
      const bw = b?.[1];
      info = { height: height != null ? parseInt(height, 10) : 0, bw: bw != null ? parseInt(bw, 10) : 0 };
    } else if (t !== "" && !t.startsWith("#") && info) {
      const url = t.startsWith("http") ? t : new URL(t, baseUrl).href;
      result.push({
        quality: info.height !== 0 ? `${info.height}p` : `bw-${info.bw}`,
        height: info.height,
        bandwidth: info.bw,
        url,
      });
      info = null;
    }
  }
  return result;
}

/** Highest resolution wins; with no RESOLUTION in the master, highest bandwidth does. */
export function bestStream(streams: MasterVariant[]): MasterVariant | null {
  if (streams.length === 0) return null;
  return streams.reduce((best, s) => {
    if (s.height !== best.height) return s.height > best.height ? s : best;
    return s.bandwidth > best.bandwidth ? s : best;
  });
}

export async function extractBest(
  iframeUrl: string,
  options?: EmbedOptions,
): Promise<StreamResult | null> {
  const host = new URL(iframeUrl).hostname;
  if (host.endsWith("zilla-networks.com")) return extractZilla(iframeUrl);
  return extractByse(iframeUrl, options);
}
