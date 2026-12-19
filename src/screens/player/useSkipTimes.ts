import { useEffect, useState, type RefObject } from 'react';
import { downloadedForEpisode } from '@/utils/downloadQueue';
import { readEpisodeRecord } from '@/services/downloadPaths';
import { fetchSkipTimesCached } from '@/services/aniskip';
import { useDownloadsStore } from '@/stores/downloadsStore';
import type { SkipTimes } from '@/types';

interface SkipTimesInput {
  slug: string;
  title: string;
  streamUrl: string | null;
  streamStatus: string;
  streamEpNumber: string | null;
  networkOkRef: RefObject<boolean | null>;
}

async function resolveSkipTimes(
  slug: string,
  title: string,
  streamEpNumber: string,
  streamUrl: string,
  networkOkRef: RefObject<boolean | null>,
): Promise<SkipTimes | null> {
  // Skip times come from AniSkip while streaming and from the download's own
  // meta.json when the copy on disk is playing. A failed lookup only means no
  // button, never a playback problem.
  if (streamUrl.startsWith('file:')) {
    const entry = downloadedForEpisode(useDownloadsStore.getState().entries, slug, streamEpNumber)
      .find((candidate) => candidate.playlistUri === streamUrl);
    return entry != null ? readEpisodeRecord(slug, streamEpNumber, entry.language)?.skip ?? null : null;
  }
  if (networkOkRef.current === false) return null;
  return fetchSkipTimesCached(slug, title, streamEpNumber).catch(() => null);
}

export function useSkipTimes({
  slug,
  title,
  streamUrl,
  streamStatus,
  streamEpNumber,
  networkOkRef,
}: SkipTimesInput): SkipTimes | null {
  const [skipState, setSkipState] = useState<{ key: string; times: SkipTimes | null } | null>(null);

  useEffect(() => {
    if (streamStatus !== 'success' || streamUrl == null || streamEpNumber == null || title === '') return;
    const key = `${slug}_${streamEpNumber}`;
    let cancelled = false;
    void resolveSkipTimes(slug, title, streamEpNumber, streamUrl, networkOkRef).then((skip) => {
      if (!cancelled) setSkipState({ key, times: skip });
    });
    return () => { cancelled = true; };
  }, [streamStatus, streamUrl, slug, title, streamEpNumber, networkOkRef]);

  // Keyed read: an episode whose lookup is still running shows nothing instead
  // of the previous episode's intervals
  if (streamEpNumber == null || skipState == null) return null;
  return skipState.key === `${slug}_${streamEpNumber}` ? skipState.times : null;
}
