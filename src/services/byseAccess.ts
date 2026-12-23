import { p256 } from '@noble/curves/nist.js';
import { SourceError } from '@/utils/errors';
import { withTimeout } from '@/utils/withTimeout';

// The Byse API rejects Chrome user agents at its WAF; this mobile Safari UA
// passes and is also used for the playlist requests.
export const BYSE_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36';

export interface ByseFingerprint {
  token: string;
  viewer_id: string;
  device_id: string;
  confidence: number;
}

const ACCESS_TIMEOUT_MS = 15_000;
const EXPIRY_MARGIN_MS = 30_000;

const jsonHeaders = {
  'Content-Type': 'application/json',
  // The WAF rejects Accept: application/json; RN fetch may default to it
  Accept: '*/*',
  'User-Agent': BYSE_USER_AGENT,
};

let cached: { fingerprint: ByseFingerprint; expiresAt: number } | null = null;

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function requestJson(
  url: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  label: string,
): Promise<Record<string, unknown>> {
  return withTimeout(
    signal,
    ACCESS_TIMEOUT_MS,
    async (requestSignal) => {
      const response = await fetch(url, { ...init, signal: requestSignal });
      const text = await response.text();
      if (!response.ok) throw new SourceError(`${label} HTTP ${response.status}`, 'VIDEO_ERROR');
      try {
        return JSON.parse(text) as Record<string, unknown>;
      } catch {
        throw new SourceError(`${label}: respuesta ilegible`, 'PARSER_ERROR');
      }
    },
    `${label} no respondió`,
  );
}

async function attest(origin: string, signal?: AbortSignal): Promise<{ fingerprint: ByseFingerprint; expiresAt: number }> {
  const challenge = await requestJson(
    `${origin}/api/videos/access/challenge`,
    { method: 'POST', headers: jsonHeaders },
    signal,
    'Byse challenge',
  );
  const nonce = typeof challenge['nonce'] === 'string' ? challenge['nonce'] : '';
  const challengeId = typeof challenge['challenge_id'] === 'string' ? challenge['challenge_id'] : '';
  if (nonce === '' || challengeId === '') {
    throw new SourceError('Byse challenge incompleto', 'PARSER_ERROR');
  }

  // Hermes has no global crypto.getRandomValues; Expo provides the CSPRNG.
  // Imported lazily so the bun self-checks never load the native module.
  const { getRandomBytes } = await import('expo-crypto');
  const { secretKey } = p256.keygen(getRandomBytes(48));
  const publicKey = p256.getPublicKey(secretKey, false);
  const signature = p256.sign(new TextEncoder().encode(nonce), secretKey);
  const publicJwk = {
    kty: 'EC',
    crv: 'P-256',
    x: base64url(publicKey.slice(1, 33)),
    y: base64url(publicKey.slice(33)),
    ext: true,
  };

  const client = {
    user_agent: BYSE_USER_AGENT,
    platform: 'Linux armv81',
    languages: ['es-MX', 'es'],
    timezone: 'America/Mexico_City',
    screen_width: 412,
    screen_height: 915,
    pixel_ratio: 2.6,
    hardware_concurrency: 8,
    device_memory: 8,
    touch_points: 5,
    pointer_type: 'coarse,touch',
    extra: { vendor: 'Google Inc.', appVersion: '5.0' },
    environment: {
      wd: 'missing',
      gl: 0,
      pt: 0,
      pf: 'Linux armv81',
      ow: 412,
      oh: 915,
      av: true,
      sc: true,
    },
  };

  const att = await requestJson(
    `${origin}/api/videos/access/attest`,
    {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        viewer_id: '',
        device_id: '',
        challenge_id: challengeId,
        nonce,
        signature: base64url(signature),
        public_key: publicJwk,
        client,
        storage: {},
        attributes: { entropy: 'high' },
      }),
    },
    signal,
    'Byse attest',
  );

  const token = typeof att['token'] === 'string' ? att['token'] : '';
  const viewerId = typeof att['viewer_id'] === 'string' ? att['viewer_id'] : '';
  const deviceId = typeof att['device_id'] === 'string' ? att['device_id'] : '';
  const confidence = typeof att['confidence'] === 'number' ? att['confidence'] : 0;
  if (token === '' || viewerId === '' || deviceId === '') {
    throw new SourceError('Byse attest incompleto', 'PARSER_ERROR');
  }
  const parsedExpiry = typeof att['expires_at'] === 'string' ? Date.parse(att['expires_at']) : NaN;
  const expiresAt = Number.isNaN(parsedExpiry) ? Date.now() + 5 * 60_000 : parsedExpiry;
  return { fingerprint: { token, viewer_id: viewerId, device_id: deviceId, confidence }, expiresAt };
}

export async function getByseFingerprint(origin: string, signal?: AbortSignal): Promise<ByseFingerprint> {
  if (cached != null && cached.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return cached.fingerprint;
  const fresh = await attest(origin, signal);
  cached = { fingerprint: fresh.fingerprint, expiresAt: fresh.expiresAt };
  return fresh.fingerprint;
}
