import { CACHE_PREFIXES, CACHE_TTL, TIMEOUTS } from '@/config/cache';
import type { SkipInterval, SkipTimes } from '@/types';
import { loadCached } from '@/utils/cache';
import { logger } from '@/utils/logger';
import { storage } from '@/utils/storage';

const ANISKIP_URL = 'https://api.aniskip.com/v2/skip-times';
const ANILIST_URL = 'https://graphql.anilist.co';

// The malId lives outside the TTL cache: a title never stops mapping to the
// same anime. 0 records a failed match so a Spanish-only title does not cost
// one AniList request on every playback.
const MAL_KEY_PREFIX = 'aniskip_mal';

/**
 * The site gives no MAL id and AniSkip keys everything off one, so the title
 * goes through AniList first. A match is accepted only when the site's title
 * agrees with one of AniList's own titles; guessing the top search hit would
 * attach another show's openings to the wrong episodes.
 */
export function normalizeTitle(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function titleMatches(siteTitle: string, candidates: readonly string[]): boolean {
  const site = normalizeTitle(siteTitle);
  if (site.length < 4) return false;
  return candidates.some((candidate) => {
    const other = normalizeTitle(candidate);
    if (other.length < 4) return false;
    if (site === other) return true;
    if (!site.includes(other) && !other.includes(site)) return false;
    // "Re:Zero" inside "Re:Zero kara Hajimeru Isekai Seikatsu" is a real match;
    // a six-character floor keeps "Boku" matching "Bokurano" out
    return Math.min(site.length, other.length) >= 6;
  });
}

interface AniskipResult {
  interval?: { startTime?: number; endTime?: number };
  skipType?: string;
}

export function parseSkipResponse(body: string): SkipTimes {
  let parsed: { results?: AniskipResult[] } | null = null;
  try {
    parsed = JSON.parse(body) as { results?: AniskipResult[] } | null;
  } catch {
    return { op: null, ed: null };
  }
  const out: SkipTimes = { op: null, ed: null };
  for (const result of parsed?.results ?? []) {
    const { startTime, endTime } = result.interval ?? {};
    if (typeof startTime !== 'number' || typeof endTime !== 'number') continue;
    const interval: SkipInterval = { start: startTime, end: endTime };
    if (result.skipType === 'op' && out.op == null) out.op = interval;
    if (result.skipType === 'ed' && out.ed == null) out.ed = interval;
  }
  return out;
}

/** One request under a timeout of its own, tied to the caller's abort. */
async function fetchWithTimeout(url: string, init: RequestInit, signal: AbortSignal): Promise<Response> {
  const controller = new AbortController();
  const onAbort = (): void => controller.abort();
  if (signal.aborted) controller.abort();
  else signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), TIMEOUTS.UPDATE_CHECK);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

interface AniListMedia {
  idMal?: number | null;
  title?: { romaji?: string | null; english?: string | null };
  synonyms?: readonly string[];
}

async function queryAniList(title: string, signal: AbortSignal): Promise<AniListMedia | null> {
  const res = await fetchWithTimeout(
    ANILIST_URL,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: 'query ($search: String) { Media(search: $search, type: ANIME) { idMal title { romaji english } synonyms } }',
        variables: { search: title },
      }),
    },
    signal,
  );
  if (!res.ok) return null;
  const body = (await res.json()) as { data?: { Media?: AniListMedia | null } };
  return body.data?.Media ?? null;
}

function mediaTitles(media: AniListMedia): string[] {
  return [media.title?.romaji, media.title?.english, ...(media.synonyms ?? [])]
    .filter((name): name is string => typeof name === 'string');
}

async function resolveMalId(slug: string, title: string, signal: AbortSignal): Promise<number | null> {
  const key = `${MAL_KEY_PREFIX}_${slug}`;
  try {
    const known = await storage.get<number>(key);
    if (known != null) return known === 0 ? null : known;
    // A too-short title cannot be matched confidently, and caching that as a
    // miss would lock the slug out forever; a real title eventually arrives
    if (title.trim().length < 4) return null;

    const media = await queryAniList(title, signal);
    const idMal = typeof media?.idMal === 'number' ? media.idMal : null;
    if (media == null || idMal == null) {
      await storage.set(key, 0);
      return null;
    }
    if (!titleMatches(title, mediaTitles(media))) {
      logger.info('aniskip', `No confident MAL match for "${title}" (AniList offered ${idMal})`);
      await storage.set(key, 0);
      return null;
    }
    logger.debug('aniskip', `${slug} → MAL ${idMal}`);
    await storage.set(key, idMal);
    return idMal;
  } catch (error) {
    // Skip times are a convenience: a failed lookup leaves the player without
    // the button but never touches playback
    if ((error as { name?: string } | null)?.name === 'AbortError') throw error;
    logger.warn('aniskip', `MAL id lookup failed for ${slug}`, error);
    return null;
  }
}

/**
 * Opening and ending intervals for one episode, cached for a week under the
 * slug. Both-null results are cached too: an episode without skip data should
 * not re-ask AniSkip on every replay.
 */
export async function fetchSkipTimesCached(
  slug: string,
  title: string,
  number: string,
  options: { signal?: AbortSignal } = {},
): Promise<SkipTimes> {
  return loadCached<SkipTimes>(
    `${CACHE_PREFIXES.SKIP}_${slug}_${number}`,
    async (signal) => {
      // episodeLength 0 returns every stored variant; the player discards any
      // that do not fit the episode it is playing
      const malId = await resolveMalId(slug, title, signal);
      if (malId == null) return { op: null, ed: null };
      const url = `${ANISKIP_URL}/${malId}/${encodeURIComponent(number)}?types=op&types=ed&episodeLength=0`;
      const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, signal);
      // 404 is AniSkip's "no skip times" answer, not a failure
      if (!res.ok) return { op: null, ed: null };
      return parseSkipResponse(await res.text());
    },
    { ttl: CACHE_TTL.SKIP, signal: options.signal },
  );
}
