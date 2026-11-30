import type { HistoryItem } from "@/types";

/**
 * Episodes the watch history keeps. It is the only record of progress, so the
 * cap has to cover a long series (500 entries is roughly 75 KB of storage).
 */
export const HISTORY_LIMIT = 500;

/** Newest first, one entry per episode, capped at `limit`. */
export function withHistoryEntry(
  list: HistoryItem[],
  item: HistoryItem,
  limit = HISTORY_LIMIT,
): HistoryItem[] {
  const newItem = { ...item, timestamp: Date.now() };
  return [newItem, ...list.filter(
    (i) => i.url !== newItem.url || i.number !== newItem.number,
  )].slice(0, limit);
}

export function makeHistoryEntry(params: {
  title: string; image: string; url: string; number: string;
  progress?: number | null; duration?: number | null;
}): HistoryItem {
  return {
    title: params.title, image: params.image, url: params.url,
    number: params.number, progress: params.progress ?? undefined,
    duration: params.duration ?? undefined, timestamp: Date.now(),
  };
}

export function addToHistorySafe(
  addToHistoryFn: (item: HistoryItem) => Promise<void>,
  item: HistoryItem,
): void {
  void addToHistoryFn(item).catch(() => {});
}

export function findHistoryEntry(lastViewed: HistoryItem[], url: string, number: string): HistoryItem | undefined {
  return lastViewed.find((h) => h.url === url && h.number === number);
}
