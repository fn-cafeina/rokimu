export const CACHE_PREFIXES = {
  HOME: "ch_home",
  SEARCH: "search",
  ANIME: "anime",
  STREAM: "stream",
  SERVERS: "servers",
  SKIP: "skip",
} as const;

// Effective TTLs are ~70% of these values: loadCached treats the last 30% of
// the window as stale and refetches (HOME expires at 4.2h, DETAILS at 8.4h).
// Set the number here to the full window you want, not the effective one.
export const CACHE_TTL = {
  DEFAULT: 6 * 60 * 60 * 1000,
  HOME: 6 * 60 * 60 * 1000,
  SEARCH: 30 * 60 * 1000,
  DETAILS: 12 * 60 * 60 * 1000,
  SERVERS: 10 * 60 * 1000,
  // Byse play URLs carry a 3h token (e=10800): a dead stream is dropped on
  // playback error, so replaying after minutes should not redo the captcha
  STREAM: 2 * 60 * 60 * 1000,
  // Skip times barely move: votes shift an edge seconds at a time
  SKIP: 7 * 24 * 60 * 60 * 1000,
} as const;

// Fraction of the window loadCached treats as stale and refetches. In-memory
// layers use the same cut so they never outlive what the disk would serve.
export const STALE_FRACTION = 0.3;

export const LIMITS = {
  CACHE_MAX_ENTRY_SIZE: 1024 * 1024, // 1MB
} as const;

export const TIMEOUTS = {
  REQUEST_TIMEOUT: 30_000,
  UPDATE_CHECK: 10_000,
  MAX_ATTEMPTS: 3,
  // A timeout says the host is not answering at all; a second 30s wait buys
  // nothing, while a 5xx or a 429 is worth the third try
  TIMEOUT_ATTEMPTS: 2,
  RETRY_BASE_DELAY: 1_000,
  RETRY_MAX_DELAY: 4_000,
} as const;
