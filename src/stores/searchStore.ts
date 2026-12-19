import { create } from 'zustand';
import { source, type RawSearchItem } from '@/services/source';
import { loadCached } from '@/utils/cache';
import { withAuthRetry } from '@/utils/retry';
import { ResourceRunner, resourceInitialState, type ResourceState } from '@/utils/resource';
import { logger } from '@/utils/logger';
import { CACHE_PREFIXES, CACHE_TTL, STALE_FRACTION } from '@/config/cache';
import { coverUrl } from '@/config/source';
import type { Anime } from '@/types';

// One cache entry per query.
// The query itself is the key: collapsing punctuation merged distinct queries
// ("one piece" / "one-piece") into a single entry.
function searchCacheKey(query: string): string {
  return `${CACHE_PREFIXES.SEARCH}_${query.trim().toLowerCase()}`;
}

// Large result sets exceed the storage cache limit and get dropped, so repeat
// searches re-hit the network and the site throttles them with an empty 200.
// This in-memory layer has no size limit and serves repeats instantly.
const MEMORY_MAX_ENTRIES = 12;
const memoryResults = new Map<string, { payload: RawSearchItem[]; expiresAt: number }>();

function memoryGet(key: string): RawSearchItem[] | null {
  const entry = memoryResults.get(key);
  if (entry == null) return null;
  if (Date.now() >= entry.expiresAt) {
    memoryResults.delete(key);
    return null;
  }
  return entry.payload;
}

function memorySet(key: string, payload: RawSearchItem[]): void {
  if (payload.length === 0) return;
  memoryResults.delete(key);
  // Same cut as the disk layer's stale window: memory never serves an entry
  // the disk would have refetched
  memoryResults.set(key, { payload, expiresAt: Date.now() + CACHE_TTL.SEARCH * (1 - STALE_FRACTION) });
  if (memoryResults.size > MEMORY_MAX_ENTRIES) {
    const oldest = memoryResults.keys().next().value;
    if (oldest != null) memoryResults.delete(oldest);
  }
}

function toAnime(item: RawSearchItem): Anime {
  return {
    title: item.title,
    image: coverUrl(item.id),
    url: item.slug,
    status: item.categoryName ?? '',
  };
}

interface SearchState {
  results: ResourceState<Anime[]>;
  lastSearchTerm: string;
  fetchSearch: (query: string, force?: boolean) => Promise<void>;
  cancelSearch: () => void;
  resetSearch: () => void;
  setSearchTerm: (term: string) => void;
}

export const useSearchStore = create<SearchState>((set, get) => {
  const resultsRunner = new ResourceRunner<Anime[]>({
    tag: 'search',
    get: () => get().results,
    set: (results) => set({ results }),
  });

  return {
    results: resourceInitialState<Anime[]>(),
    lastSearchTerm: '',

    fetchSearch: async (query: string, force = false) => {
      const trimmed = query.trim();
      if (!trimmed) {
        resultsRunner.reset();
        return;
      }

      const cacheKey = searchCacheKey(trimmed);
      await resultsRunner.load(trimmed, async (signal) => {
        if (!force) {
          const memory = memoryGet(cacheKey);
          if (memory != null) {
            logger.debug('search', `Memory hit for "${trimmed}" (${memory.length} items)`);
            return memory.map(toAnime);
          }
        }
        const raw = await withAuthRetry(
          (attempt) =>
            loadCached(cacheKey, (sig) => source.searchRaw(trimmed, { signal: sig }), {
              ttl: CACHE_TTL.SEARCH,
              signal,
              force: attempt > 0 ? true : force,
            }),
          {
            signal,
            maxRetries: 2,
            tag: 'search',
          },
        );
        if (raw.length > 0) memorySet(cacheKey, raw);
        return raw.map(toAnime);
      });
    },

    cancelSearch: () => {
      resultsRunner.cancel();
    },

    resetSearch: () => {
      resultsRunner.reset();
    },

    setSearchTerm: (term: string) => set({ lastSearchTerm: term }),
  };
});
