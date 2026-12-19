import type { Episode, EpisodeRange } from "@/types";

export function orderEpisodes(episodes: Episode[]): Episode[] {
  return [...episodes].sort((a, b) => {
    const na = Number(a.number) || 0;
    const nb = Number(b.number) || 0;
    return na - nb;
  });
}

function buildRanges(episodes: Episode[]): EpisodeRange[] {
  if (!episodes.length) return [];
  const last = episodes[episodes.length - 1];
  if (last == null) return [];
  if (episodes.length <= 50) {
    return [{ label: `1-${last.number}`, start: 0, end: episodes.length }];
  }
  return Array.from({ length: Math.ceil(episodes.length / 50) }, (_, i) => {
    const start = i * 50;
    const end = Math.min(start + 50, episodes.length);
    const first = episodes[start];
    const endEpisode = episodes[end - 1];
    const label = `${first?.number ?? ''}-${endEpisode?.number ?? ''}`;
    return { label, start, end };
  });
}

function getVisibleEpisodes(
  episodes: Episode[],
  ranges: EpisodeRange[],
  activeRangeIdx: number,
  ascending: boolean,
): Episode[] {
  // persisted idx can outlive a shrunken list; fall back to first range
  const range = ranges[activeRangeIdx] ?? ranges[0];
  if (range == null) return [];
  const slice = episodes.slice(range.start, range.end);
  return ascending ? slice : [...slice].reverse();
}

export function computeEpisodePagination(
  episodes: Episode[] | undefined,
  order: "asc" | "desc",
  activeRangeIdx: number,
): { ranges: EpisodeRange[]; visibleEpisodes: Episode[] } {
  const ordered = episodes != null && episodes.length > 0 ? orderEpisodes(episodes) : [];
  const ranges = buildRanges(ordered);
  const visibleEpisodes = getVisibleEpisodes(ordered, ranges, activeRangeIdx, order === "asc");
  return { ranges, visibleEpisodes };
}
