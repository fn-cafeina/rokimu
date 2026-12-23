import { SourceError, isCancelled } from '@/utils/errors';
import { withTimeout } from '@/utils/withTimeout';
import { currentUserAgent } from '@/services/userAgent';
import { ZILLA_FETCH_METADATA, SOURCE_REFERER } from '@/config/source';
import { decrypt, powSolve, type PlaybackData } from './byseCrypto';
import { bestStream, parseMaster, type MasterVariant } from './masterPlaylist';
import { BYSE_USER_AGENT, getByseFingerprint, type ByseFingerprint } from './byseAccess';

export { decrypt, powSolve, byseHash, selectKeyParts } from './byseCrypto';
export { parseMaster, bestStream } from './masterPlaylist';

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
  contentType?: 'hls';
}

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
      if (!okStatuses(response.status)) throw new SourceError(`${label} HTTP ${response.status}`, 'VIDEO_ERROR');
      return { status: response.status, text };
    },
    `${label} no respondió`,
  );
}

function readJson(text: string, label: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new SourceError(`${label}: respuesta ilegible`, 'PARSER_ERROR');
  }
}

/**
 * Zilla (the site's default "HLS" server): the play page never needs fetching,
 * the playlist path is the play URL's hash, and the segments only ask for the
 * fetch-metadata headers a browser would send. The playlist itself is plain
 * VOD fMP4 with no encryption keys.
 */
export function extractZilla(iframeUrl: string): StreamResult {
  const segments = new URL(iframeUrl).pathname.split('/').filter(Boolean);
  // A play URL is always /play/<hash>: anything else cannot map to a playlist
  if (segments.length < 2) throw new SourceError('URL de Zilla ilegible', 'PARSER_ERROR');
  const hash = segments[segments.length - 1] ?? '';
  // The playlist path carries no .m3u8 extension, so the player needs the
  // content type spelled out or it sniffs the body as progressive media
  return {
    url: `https://player.zilla-networks.com/m3u8/${hash}`,
    headers: { ...ZILLA_FETCH_METADATA, 'User-Agent': currentUserAgent(), Referer: SOURCE_REFERER },
    contentType: 'hls',
  };
}

const jsonHeaders = (ua: string): Record<string, string> => ({
  'Content-Type': 'application/json',
  // The WAF rejects Accept: application/json
  Accept: '*/*',
  'User-Agent': ua,
});

type ByseApi = (operation: string) => string;

function cancelledRequest(): Error {
  const cancelled = new Error('Request cancelled');
  cancelled.name = 'AbortError';
  return cancelled;
}

async function requestCaptcha(
  api: ByseApi,
  headers: Record<string, string>,
  fingerprint: ByseFingerprint,
  signal: AbortSignal | undefined,
): Promise<{ nonce: string; difficulty: number; powToken: string }> {
  const res = await embedFetch(
    api('captcha'),
    { method: 'POST', headers, body: JSON.stringify({ fingerprint }) },
    signal,
    'Byse captcha',
  );
  const captcha = readJson(res.text, 'Byse captcha');
  const nonce = typeof captcha['pow_nonce'] === 'string' ? captcha['pow_nonce'] : '';
  const difficulty = typeof captcha['pow_difficulty'] === 'number' ? captcha['pow_difficulty'] : 0;
  const powToken = typeof captcha['pow_token'] === 'string' ? captcha['pow_token'] : '';
  if (nonce === '' || powToken === '') throw new SourceError('Byse captcha incompleto', 'PARSER_ERROR');
  return { nonce, difficulty, powToken };
}

async function solveCaptcha(
  nonce: string,
  difficulty: number,
  signal: AbortSignal | undefined,
): Promise<string> {
  const solution = await powSolve(nonce, difficulty, undefined, signal);
  if (solution != null) return solution;
  if (signal?.aborted) throw cancelledRequest();
  throw new SourceError('Byse captcha sin solución a tiempo', 'TIMEOUT');
}

async function verifyCaptcha(
  api: ByseApi,
  headers: Record<string, string>,
  powToken: string,
  solution: string,
  fingerprint: ByseFingerprint,
  signal: AbortSignal | undefined,
): Promise<string> {
  const res = await embedFetch(
    api('captcha/verify'),
    { method: 'POST', headers, body: JSON.stringify({ pow_token: powToken, solution, fingerprint }) },
    signal,
    'Byse verify',
  );
  const verified = readJson(res.text, 'Byse verify');
  const captchaToken = typeof verified['token'] === 'string' ? verified['token'] : '';
  if (verified['status'] !== 'ok' || captchaToken === '') {
    throw new SourceError('Byse rechazó el captcha', 'VIDEO_ERROR');
  }
  return captchaToken;
}

/** Returns "spent" when the captcha token no longer buys playback. */
async function requestPlayback(
  api: ByseApi,
  headers: Record<string, string>,
  captchaToken: string,
  fingerprint: ByseFingerprint,
  signal: AbortSignal | undefined,
): Promise<unknown | 'spent'> {
  const res = await embedFetch(
    api('playback'),
    {
      method: 'POST',
      headers: { ...headers, 'X-Captcha-Token': captchaToken },
      body: JSON.stringify({ fingerprint }),
    },
    signal,
    'Byse playback',
    (status) => status === 200 || status === 428,
  );
  if (res.status === 428) return 'spent'; // token spent: buy another one
  const config = readJson(res.text, 'Byse playback');
  const raw = config['playback'];
  if (raw == null || typeof raw !== 'object') throw new SourceError('No playback data from Byse API', 'PARSER_ERROR');
  return raw;
}

function decryptPlayback(raw: unknown): DecryptedData {
  let decrypted: DecryptedData;
  try {
    decrypted = JSON.parse(decrypt(raw as PlaybackData)) as DecryptedData;
  } catch (e: unknown) {
    if (e instanceof SourceError || isCancelled(e)) throw e;
    throw new SourceError('Byse payload unreadable', 'PARSER_ERROR');
  }
  if (decrypted.sources.length === 0) throw new SourceError('No sources in decrypted Byse data', 'PARSER_ERROR');
  return decrypted;
}

async function fetchMasterVariants(
  sources: VideoSource[],
  ua: string,
  signal: AbortSignal | undefined,
): Promise<MasterVariant[]> {
  const allStreams: MasterVariant[] = [];
  for (const src of sources) {
    const su = src.url ?? src.file;
    if (su == null || su.length === 0) continue;
    const master = await embedFetch(
      su,
      { headers: { 'User-Agent': ua, Accept: '*/*' } },
      signal,
      'Master playlist',
    );
    allStreams.push(...parseMaster(master.text, su));
  }
  return allStreams;
}

/**
 * Byse embed: a proof-of-work captcha buys a 30-minute token, the playback
 * call answers an encrypted configuration (the same AES-GCM shape the old
 * bridge spoke), and the decrypted sources are plain HLS master playlists.
 * Watch mode only: the embed mode enforces a domain allowlist we do not hold.
 */
async function extractByse(iframeUrl: string, options?: EmbedOptions): Promise<StreamResult> {
  const u = new URL(iframeUrl);
  const code = u.pathname.split('/').filter(Boolean).pop();
  if (code == null || code === '') throw new SourceError('URL de Byse ilegible', 'PARSER_ERROR');
  const api: ByseApi = (operation) => `${u.origin}/api/videos/${encodeURIComponent(code)}/${operation}`;
  const ua = BYSE_USER_AGENT;
  const headers = jsonHeaders(ua);
  const fingerprint = await getByseFingerprint(u.origin, options?.signal);

  for (let attempt = 0; attempt < 2; attempt++) {
    const captcha = await requestCaptcha(api, headers, fingerprint, options?.signal);
    const solution = await solveCaptcha(captcha.nonce, captcha.difficulty, options?.signal);
    const captchaToken = await verifyCaptcha(api, headers, captcha.powToken, solution, fingerprint, options?.signal);
    const raw = await requestPlayback(api, headers, captchaToken, fingerprint, options?.signal);
    if (raw === 'spent') continue;

    const decrypted = decryptPlayback(raw);
    const allStreams = await fetchMasterVariants(decrypted.sources, ua, options?.signal);
    const best = bestStream(allStreams);
    if (!best) throw new SourceError('No master variant in Byse sources', 'PARSER_ERROR');
    return { url: best.url, headers: { 'User-Agent': ua, Accept: '*/*' }, contentType: 'hls' };
  }

  throw new SourceError('Byse playback rechazado tras el captcha', 'VIDEO_ERROR');
}

export async function extractBest(
  iframeUrl: string,
  options?: EmbedOptions,
): Promise<StreamResult | null> {
  const host = new URL(iframeUrl).hostname;
  if (host.endsWith('zilla-networks.com')) return extractZilla(iframeUrl);
  return extractByse(iframeUrl, options);
}
