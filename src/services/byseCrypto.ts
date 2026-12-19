import { gcm } from "@noble/ciphers/aes.js";
import { bytesToUtf8 } from "@noble/ciphers/utils.js";

export interface PlaybackData {
  algorithm: string;
  iv: string;
  payload: string;
  key_parts: string[];
  version: string;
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
