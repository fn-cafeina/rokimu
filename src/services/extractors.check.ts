import { gcm } from '@noble/ciphers/aes.js';
import { bestStream, byseHash, decrypt, extractZilla, parseMaster, powSolve, selectKeyParts } from './extractors';
import { currentUserAgent } from '@/services/userAgent';

function leadingZeroBitsOf(digest: Uint32Array): number {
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

function assertEqual(actual: unknown, expected: unknown, message: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${message}: got ${a}, want ${e}`);
}

function didThrow(fn: () => unknown, message: string): void {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  if (!threw) throw new Error(message);
}

function b64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// 30 key parts, 16 bytes each: any picked pair is a valid 256-bit GCM key
const partBytes = (i: number) => new Uint8Array(Array.from({ length: 16 }, (_, j) => i * 2 + j));
const parts = Array.from({ length: 30 }, (_, i) => b64url(partBytes(i)));

// selectKeyParts: version n picks parts n and 31-n (1-indexed)
assertEqual(
  selectKeyParts({ algorithm: 'gcm', iv: '', payload: '', key_parts: parts, version: '5' }),
  [parts[4], parts[25]],
  'version 5 picks parts 5 and 26',
);
assertEqual(
  selectKeyParts({ algorithm: 'gcm', iv: '', payload: '', key_parts: parts, version: '1' }),
  [parts[0], parts[29]],
  'version 1 picks parts 1 and 30',
);
assertEqual(
  selectKeyParts({ algorithm: 'gcm', iv: '', payload: '', key_parts: parts, version: '13' }),
  [parts[12], parts[17]],
  'version 13 picks parts 13 and 18',
);
// Out-of-range versions ride the raw list, and decrypt still answers
assertEqual(
  selectKeyParts({ algorithm: 'gcm', iv: '', payload: '', key_parts: parts, version: '40' }),
  parts,
  'version 40 keeps every part',
);

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function seal(message: Uint8Array, key: Uint8Array, iv: Uint8Array): string {
  // ciphertext || tag, the same shape the source ships
  return b64url(gcm(key, iv).encrypt(message));
}

{
  const iv = new Uint8Array(12).fill(7);
  const data = {
    algorithm: 'gcm',
    iv: b64url(iv),
    payload: seal(utf8('Roundtrip'), new Uint8Array([...partBytes(12), ...partBytes(17)]), iv),
    key_parts: parts,
    version: '13',
  };
  assertEqual(decrypt(data), 'Roundtrip', 'decrypt: version 13 roundtrip');
}

// --- byseHash / powSolve ---

// Captured from a live captcha: sha256 it is not — the custom digest must
// match the solver the site ships, bit for bit
const digest = byseHash('47c3ece1abab972fbcbd99b57438a7de:104926');
assertEqual(leadingZeroBitsOf(digest) >= 16, true, 'byseHash: captured counter reaches difficulty 16');

// A wrong counter must not pass
assertEqual(
  leadingZeroBitsOf(byseHash('47c3ece1abab972fbcbd99b57438a7de:104925')) >= 16,
  false,
  'byseHash: neighbour counter fails',
);

// The live vectors resolve to the exact counters the real flow accepted
assertEqual(await powSolve('47c3ece1abab972fbcbd99b57438a7de', 16, 30_000), '104926', 'powSolve: live vector one');
assertEqual(await powSolve('01036ee692a70b96cbfbbcab7e503c5d', 16, 60_000), '126117', 'powSolve: live vector two');

// Zero difficulty answers immediately
assertEqual(await powSolve('anything', 0), '0', 'powSolve: zero difficulty');

// An aborted caller stops the solver instead of hashing until the deadline
{
  const already = new AbortController();
  already.abort();
  assertEqual(await powSolve('abc', 20, 60_000, already.signal), null, 'powSolve: pre-aborted signal');

  const midRun = new AbortController();
  setTimeout(() => midRun.abort(), 50);
  const startedAt = Date.now();
  const result = await powSolve('abc', 32, 60_000, midRun.signal);
  assertEqual(result, null, 'powSolve: abort mid-run');
  assertEqual(Date.now() - startedAt < 5_000, true, 'powSolve: abort stops within a batch');
}

// --- extractZilla ---

{
  const result = extractZilla('https://player.zilla-networks.com/play/9c2aa9fb2d901bdb3e5178439322337c');
  assertEqual(
    result.url,
    'https://player.zilla-networks.com/m3u8/9c2aa9fb2d901bdb3e5178439322337c',
    'extractZilla: playlist path is the play hash',
  );
  assertEqual(
    result.headers,
    {
      'Sec-Fetch-Dest': 'empty',
      'Sec-Fetch-Mode': 'cors',
      'Sec-Fetch-Site': 'same-origin',
      'User-Agent': currentUserAgent(),
      Referer: 'https://animeav1.com/',
    },
    'extractZilla: segment headers',
  );
}

didThrow(() => extractZilla('https://player.zilla-networks.com/play/'), 'extractZilla: empty hash rejects');

// --- master playlist selection ---

{
  // No RESOLUTION anywhere: the higher BANDWIDTH must win, not the first line
  const bwOnly = parseMaster(
    '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=5000000\nhigh.m3u8\n',
    'https://cdn.example.com/master.m3u8',
  );
  assertEqual(bestStream(bwOnly)?.url, 'https://cdn.example.com/high.m3u8', 'bestStream: bandwidth only');

  // Resolution beats bandwidth when both are present
  const mixed = parseMaster(
    '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=9000000,RESOLUTION=1280x720\n720.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=1920x1080\n1080.m3u8\n',
    'https://cdn.example.com/master.m3u8',
  );
  assertEqual(bestStream(mixed)?.quality, '1080p', 'bestStream: height wins');
}
