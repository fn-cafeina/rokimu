import type { CacheEntry, StreamUrlResult } from "@/types";
import { CACHE_PREFIXES, CACHE_TTL, LIMITS, STALE_FRACTION } from "@/config/cache";
import { storage } from "./storage";
import { logger } from "./logger";
import { isAuthError, isCancelled, CancelledError, SourceError } from "./errors";
import { source } from "@/services/source";
import { ANIME_SNAPSHOT_PREFIX } from "./animeSnapshot";
import { CacheIndex } from "./cacheRules";

/**
 * Read-through cache with one contract: return the payload, or throw.
 * Cancellations always throw CancelledError so callers can never mistake an
 * aborted request for empty data. Cache read/write failures are internal and
 * never propagate — they only skip the cache layer.
 */
async function readCacheEntry<T>(
  cacheKey: string,
  ttl: number | undefined,
  isValid: ((data: T) => boolean) | undefined,
): Promise<T | null> {
  try {
    const cached = await storage.get<CacheEntry<T>>(cacheKey);
    if (cached && typeof cached.expiration === "number" && Date.now() < cached.expiration) {
      const isStale = cached.expiration - Date.now() < (ttl ?? CACHE_TTL.DEFAULT) * STALE_FRACTION;
      if (!isStale && (isValid == null || isValid(cached.payload))) {
        logger.debug("cache", `Hit "${cacheKey}"`);
        return cached.payload;
      }
      logger.debug("cache", isStale ? `Stale "${cacheKey}", refetching` : `Invalid hit "${cacheKey}", refetching`);
    } else {
      logger.debug("cache", `Miss "${cacheKey}", fetching`);
    }
  } catch {
    // Cache read failure only means no cached value available
  }
  return null;
}

async function writeCacheEntry<T>(cacheKey: string, data: T, ttl: number | undefined): Promise<void> {
  try {
    if (data == null) {
      logger.debug("cache", `Null result for "${cacheKey}", skipping write`);
      return;
    }
    // One serialization: the size check and the write share the same string
    const entry: CacheEntry<T> = { payload: data, expiration: Date.now() + (ttl ?? CACHE_TTL.DEFAULT) };
    const serialized = JSON.stringify(entry);
    if (serialized.length <= LIMITS.CACHE_MAX_ENTRY_SIZE) {
      await storage.setRaw(cacheKey, serialized);
      cacheIndex.remember(cacheKey, entry.expiration);
      if (cacheKey.startsWith(`${CACHE_PREFIXES.SEARCH}_`)) void pruneSearchCache();
    } else {
      logger.warn("cache", `Entry "${cacheKey}" too large (${(serialized.length / 1024).toFixed(1)}KB), skipping`);
    }
  } catch {
    // Cache write failure never invalidates the fetched data
  }
}

export async function loadCached<T>(
  cacheKey: string,
  fetchFn: (signal: AbortSignal) => Promise<T>,
  options: {
    ttl?: number;
    signal?: AbortSignal;
    force?: boolean;
    isValid?: (data: T) => boolean;
  } = {},
): Promise<T> {
  const { ttl, signal, force, isValid } = options;

  if (force) {
    logger.debug("cache", `Force refresh for "${cacheKey}", skipping cache`);
  } else {
    const cached = await readCacheEntry<T>(cacheKey, ttl, isValid);
    if (cached != null) return cached;
  }

  let data: T;
  try {
    data = await fetchFn(signal ?? new AbortController().signal);
  } catch (e) {
    if (isCancelled(e)) throw new CancelledError();
    if (isAuthError(e)) {
      logger.debug("cache", `Auth error for "${cacheKey}", rethrowing to ladder`);
    }
    throw e;
  }

  // Fresh data failing validation is a real failure (empty parse, degraded
  // payload): throw instead of handing every caller a payload it must judge
  if (data != null && isValid != null && !isValid(data)) {
    logger.warn("cache", `Invalid fresh result for "${cacheKey}", failing`);
    throw new SourceError(`Invalid payload for ${cacheKey}`, "PARSER_ERROR");
  }

  await writeCacheEntry(cacheKey, data, ttl);
  return data;
}

const SOURCE_VERSION_KEY = "source_version";
// Bump when the parsed payload shape changes shape across sources: the boot
// purge wipes every cached entry the new parser cannot read
const SOURCE_VERSION = "animeav1-1";

/**
 * A source change invalidates every cached payload at once: cards, details,
 * streams and snapshots were parsed by the old parser. Runs once per version.
 */
export async function purgeSourceCache(): Promise<void> {
  const stored = await storage.get<string>(SOURCE_VERSION_KEY);
  if (stored === SOURCE_VERSION) return;
  const keys = (await storage.getAllKeys()).filter(
    (key) => isCacheKey(key) || key.startsWith(ANIME_SNAPSHOT_PREFIX),
  );
  await Promise.all(keys.map((key) => storage.remove(key)));
  await cacheIndex.clear();
  await storage.set(SOURCE_VERSION_KEY, SOURCE_VERSION);
  logger.info("cache", `Purged ${keys.length} entries for source ${SOURCE_VERSION}`);
}

/**
 * Boot sweep: expired entries are never read again but still count against the
 * 6MB AsyncStorage cap, so drop them before live writes start failing.
 */
export async function pruneExpiredCache(): Promise<void> {
  const keys = (await storage.getAllKeys()).filter(isCacheKey);
  const now = Date.now();
  await Promise.all(
    keys.map(async (key) => {
      const expiration = await expirationOf(key);
      if (expiration != null && expiration < now) {
        await storage.remove(key);
        cacheIndex.forget(key);
      }
    }),
  );
  await cacheIndex.persist();
}

/**
 * One entry per search term, and the boot sweep is too far away to help a long
 * session: without this, a heavy day of searching fills AsyncStorage and the
 * writes that matter (library, download index) start failing.
 */
const SEARCH_CACHE_ENTRIES = 30;

async function pruneSearchCache(): Promise<void> {
  const prefix = `${CACHE_PREFIXES.SEARCH}_`;
  const keys = (await storage.getAllKeys()).filter((key) => key.startsWith(prefix));
  if (keys.length === 0) return;

  const now = Date.now();
  const live: { key: string; expiration: number }[] = [];
  for (const key of keys) {
    const expiration = (await expirationOf(key)) ?? 0;
    if (expiration <= now) {
      await storage.remove(key);
      cacheIndex.forget(key);
    } else {
      live.push({ key, expiration });
    }
  }

  // Over the cap the shortest-lived entries go first: they expire soonest anyway
  live.sort((a, b) => a.expiration - b.expiration);
  const excess = live.length - SEARCH_CACHE_ENTRIES;
  for (const { key } of live.slice(0, Math.max(0, excess))) {
    await storage.remove(key);
    cacheIndex.forget(key);
  }
  await cacheIndex.persist();
}

/**
 * Only the cache namespaces carry an expiration. Everything else (saved detail,
 * downloads, history) is data, and parsing it at every launch costs boot time.
 */
function isCacheKey(key: string): boolean {
  if (key.startsWith(ANIME_SNAPSHOT_PREFIX)) return false;
  return Object.values(CACHE_PREFIXES).some((prefix) => key === prefix || key.startsWith(`${prefix}_`));
}

const CACHE_INDEX_KEY = "cache_index";
const cacheIndex = new CacheIndex({
  read: () => storage.get<Record<string, number>>(CACHE_INDEX_KEY),
  write: (raw) => storage.setRaw(CACHE_INDEX_KEY, raw),
});

/** The known expiration, or the one the entry still carries from an older build. */
async function expirationOf(key: string): Promise<number | null> {
  await cacheIndex.load();
  const known = cacheIndex.get(key);
  if (known != null) return known;
  const entry = await storage.get<{ expiration?: unknown }>(key);
  if (typeof entry?.expiration !== "number") return null;
  // Learned values land on disk once the sweep ends, not per key
  cacheIndex.learn(key, entry.expiration);
  return entry.expiration;
}

// Shared resolved-stream cache used by resolveStreamCached
function streamCacheKey(server: { url: string; id: string }): string {
  return `${CACHE_PREFIXES.STREAM}_${server.url}_${server.id}`;
}

async function getCachedStream(server: { url: string; id: string }): Promise<StreamUrlResult | null> {
  const cached = await storage.get<CacheEntry<StreamUrlResult>>(streamCacheKey(server));
  if (cached != null && Date.now() < cached.expiration) return cached.payload;
  return null;
}

async function setCachedStream(server: { url: string; id: string }, result: StreamUrlResult): Promise<void> {
  const key = streamCacheKey(server);
  const expiration = Date.now() + CACHE_TTL.STREAM;
  // Index after the write lands, like loadCached: a failed write must not
  // leave a phantom entry the sweep would keep forever
  await storage.set(key, { payload: result, expiration });
  cacheIndex.remember(key, expiration);
}

/** A stream that failed at the video layer is dead: drop it so the next attempt resolves fresh */
export function invalidateCachedStream(server: { url: string; id: string }): Promise<void> {
  const key = streamCacheKey(server);
  cacheIndex.forget(key);
  return storage.remove(key);
}

/**
 * Cache-aside stream resolution with a single owner. Returns null when the
 * extractor yields no stream.
 */
export async function resolveStreamCached(
  server: { url: string; id: string },
  options: { force?: boolean; signal?: AbortSignal } = {},
): Promise<StreamUrlResult | null> {
  if (!options.force) {
    const cached = await getCachedStream(server);
    if (cached != null) return cached;
  }
  // The extractor honours the caller signal, so leaving the
  // player cancels the chain instead of letting it finish in the background
  const fresh = await source.resolveStreamUrl(server.url, { signal: options.signal });
  if (fresh != null) void setCachedStream(server, fresh).catch(() => {});
  return fresh;
}
