import { TIMEOUTS } from '@/config/cache';
import { coverUrl, SOURCE_CONFIG } from '@/config/source';
import { currentUserAgent } from '@/services/userAgent';
import { logger } from '@/utils/logger';
import { SourceError } from '@/utils/errors';
import { backoffDelay } from '@/utils/retry';
import { failurePlan, timeoutPlan } from './fetchRules';
import { extractDataNode, parseCatalog, parseDetail, parseEpisodeServers, type Pagination } from './parsers';
import { extractBest } from './extractors';
import type { AnimeDetail, VideoServer, StreamUrlResult } from '@/types';

/**
 * One JSON response under the same timeout as the request itself: a host that
 * sends headers and then stops left every caller waiting forever otherwise.
 */
interface JsonResponse {
  status: number;
  body: string;
}

/**
 * The source is a SvelteKit app: every read rides its `__data.json` endpoint,
 * so the caller keeps site URLs ("/catalogo?genre=x") and the loop rewrites
 * the path before the slash suffix.
 */
export function dataPath(path: string): string {
  const [route, query = ''] = path.split('?');
  const clean = (route ?? '').replace(/\/+$/, '');
  return query === '' ? `${clean}/__data.json` : `${clean}/__data.json?${query}`;
}

function cancelledError(): Error {
  // Navigation away or a newer request superseded this one: abort so
  // every store treats it as a silent cancellation, not a failure.
  const cancelled = new Error('Request cancelled');
  cancelled.name = 'AbortError';
  return cancelled;
}

interface AttemptContext {
  controller: AbortController;
  timedOut: () => boolean;
  cleanup: () => void;
}

function startAttempt(signal?: AbortSignal): AttemptContext {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TIMEOUTS.REQUEST_TIMEOUT);
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  return {
    controller,
    timedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

function backoff(attempt: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, backoffDelay(attempt)));
}

async function handleBadStatus(
  status: number,
  body: string,
  url: string,
  attempt: number,
  hasMoreAttempts: boolean,
): Promise<JsonResponse | 'retry'> {
  logger.info('fetch', `HTTP ${status} for ${url}`);
  const plan = failurePlan({ status, hasMoreAttempts });
  if (plan === 'auth') throw new SourceError(`Origin refused with ${status}`, 'AUTH_ERROR');
  if (plan === 'retry') {
    await backoff(attempt);
    return 'retry';
  }
  return { status, body };
}

async function handleRequestError(
  error: unknown,
  url: string,
  attempt: number,
  hasMoreAttempts: boolean,
  timedOut: boolean,
  aborted: boolean,
): Promise<'retry'> {
  if (error instanceof SourceError) throw error;
  if (error instanceof Error && error.name === 'AbortError') {
    if (timedOut && !aborted) {
      logger.warn('fetch', `Timeout (${TIMEOUTS.REQUEST_TIMEOUT / 1000}s, attempt ${attempt + 1}/${TIMEOUTS.MAX_ATTEMPTS}) for ${url}`);
      if (timeoutPlan(attempt, TIMEOUTS.TIMEOUT_ATTEMPTS) === 'retry') {
        await backoff(attempt);
        return 'retry';
      }
      throw new SourceError('Request timed out', 'TIMEOUT');
    }
    throw error; // external abort: navigation away, not a failure
  }
  logger.warn('fetch', `Network error (attempt ${attempt + 1}/${TIMEOUTS.MAX_ATTEMPTS}) for ${url}`, error);
  if (hasMoreAttempts) {
    await backoff(attempt);
    return 'retry';
  }
  throw error;
}

export async function fetchJson(path: string, options: RequestInit = {}): Promise<JsonResponse> {
  const url = path.startsWith('http') ? path : `${SOURCE_CONFIG.baseUrl}${dataPath(path)}`;
  const headers = { Accept: 'application/json', 'User-Agent': currentUserAgent(), ...options.headers };

  for (let attempt = 0; attempt < TIMEOUTS.MAX_ATTEMPTS; attempt++) {
    if (options.signal?.aborted) throw cancelledError();
    const context = startAttempt(options.signal ?? undefined);
    const hasMoreAttempts = attempt < TIMEOUTS.MAX_ATTEMPTS - 1;

    try {
      const res = await fetch(url, { ...options, headers, signal: context.controller.signal });
      const body = await res.text();

      if (!res.ok) {
        const result = await handleBadStatus(res.status, body, url, attempt, hasMoreAttempts);
        if (result === 'retry') continue;
        return result;
      }
      logger.debug('fetch', `OK ${res.status} for ${url}`);
      return { status: res.status, body };
    } catch (error) {
      await handleRequestError(error, url, attempt, hasMoreAttempts, context.timedOut(), options.signal?.aborted === true);
    } finally {
      context.cleanup();
    }
  }

  throw new Error('Unreachable: MAX_ATTEMPTS is 0');
}

/** Reads one page node, mapping the origin's in-band errors to app errors */
async function readNode(path: string, options?: RequestInit): Promise<ReturnType<typeof extractDataNode>> {
  const { status, body } = await fetchJson(path, options ?? {});
  if (status !== 200) throw new SourceError(`HTTP Error: ${status}`, 'NETWORK_ERROR');
  try {
    return extractDataNode(body);
  } catch (error) {
    if (error instanceof Error && error.message === 'challenge-body') {
      throw new SourceError('The origin answered a block page', 'AUTH_ERROR');
    }
    throw new SourceError('Unexpected response from the source', 'PARSER_ERROR');
  }
}

export interface BrowsePage {
  items: { title: string; image: string; url: string; status: string }[];
  pagination: Pagination;
}

async function getBrowsePage(
  query: string,
  options?: { signal?: AbortSignal },
): Promise<BrowsePage> {
  const { root, notFound } = await readNode(query, options);
  if (notFound || root == null) throw new SourceError(`HTTP Error: 404`, 'NETWORK_ERROR');
  const { items, pagination } = parseCatalog(root);
  logger.debug(
    'source',
    `Browse ${query} → page ${pagination.page}/${pagination.lastPage}, ${items.length} cards, first "${items[0]?.title ?? '-'}"`,
  );
  return {
    items: items.map((card) => ({ title: card.title, image: coverUrl(card.id), url: card.slug, status: card.categoryName ?? '' })),
    pagination,
  };
}

export interface RawSearchItem {
  id: string;
  title: string;
  slug: string;
  categoryName: string | null;
}

// Raw search payload; the memory and storage caches both come from this one
// route call per query
async function searchRaw(query: string, options?: { signal?: AbortSignal }): Promise<RawSearchItem[]> {
  const { root, notFound } = await readNode(`/catalogo?search=${encodeURIComponent(query)}`, options);
  if (notFound || root == null) throw new SourceError(`HTTP Error: 404`, 'NETWORK_ERROR');
  const { items } = parseCatalog(root);
  return items;
}

async function getDetails(slug: string, options?: { signal?: AbortSignal }): Promise<AnimeDetail | null> {
  const { root, notFound } = await readNode(`/media/${encodeURIComponent(slug)}`, options);
  if (notFound || root == null) return null;
  return parseDetail(root, slug);
}

async function getEpisodeServers(
  slug: string,
  number: string,
  options?: { signal?: AbortSignal },
): Promise<VideoServer[]> {
  const { root, notFound } = await readNode(`/media/${encodeURIComponent(slug)}/${encodeURIComponent(number)}`, options);
  if (notFound || root == null) throw new SourceError(`Episode not found: ${slug} ${number}`, 'NETWORK_ERROR');
  const servers = parseEpisodeServers(root);
  if (servers.length === 0) {
    throw new SourceError(`No HLS/Byse servers for ${slug} ep ${number}`, 'PARSER_ERROR');
  }
  return servers;
}

async function resolveStreamUrl(videoUrl: string, options?: { signal?: AbortSignal }): Promise<StreamUrlResult | null> {
  logger.debug('fetch', `Embed URL: ${videoUrl.slice(0, 80)}`);
  return extractBest(videoUrl, options);
}

export const source = {
  getBrowsePage,
  searchRaw,
  getDetails,
  getEpisodeServers,
  resolveStreamUrl,
};
