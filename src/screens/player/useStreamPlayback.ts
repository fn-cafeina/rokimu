import { useEffect, useRef, type RefObject } from 'react';
import type { VideoPlayer } from 'expo-video';
import { WATCHED_THRESHOLD } from '@/hooks/episodeProgress';
import { useHistoryStore } from '@/stores/historyStore';
import { findHistoryEntry } from '@/utils/history';
import { usePlayerStore } from '@/stores/playerStore';
import type { ResourceState } from '@/utils/resource';
import type { StreamUrlResult } from '@/types';

export interface StreamPlaybackInput {
  player: VideoPlayer;
  stream: ResourceState<StreamUrlResult>;
  streamUrl: string | null;
  streamEpNumber: string | null;
  slug: string;
  networkOkRef: RefObject<boolean | null>;
}

function seekToSavedProgress(player: VideoPlayer, slug: string, number: string): void {
  const match = findHistoryEntry(useHistoryStore.getState().lastViewed, slug, number);
  const progress = match?.progress ?? null;
  const duration = match?.duration ?? null;
  if (progress == null || progress <= 10) return;
  const completed = duration != null && duration > 0 && progress / duration >= WATCHED_THRESHOLD;
  if (completed) return;
  try { player.currentTime = progress; } catch {}
}

function reportVideoFailure(message: string | undefined): void {
  // A video-layer failure can be transient (decoder, memory, surface): never
  // delete the local file here, only report the error
  usePlayerStore.getState().failStream({ type: 'VIDEO_ERROR', message: message ?? 'Video player error' });
}

/**
 * A stream can resolve fine and still die at the video layer (expired CDN
 * token, rejected playback): settle it as a real error instead of leaving
 * a mounted player that never plays. Ignored while a request is in flight,
 * so a resolution still loading owns its own settling. One reload of the
 * same media comes first: ExoPlayer reports recoverable failures as errors.
 */
function attachStatusHandler(
  player: VideoPlayer,
  stream: ResourceState<StreamUrlResult>,
  streamUrl: string | null,
  errorReloadRef: RefObject<string | null>,
): () => void {
  const sub = player.addListener('statusChange', ({ status, error }) => {
    if (status !== 'error' || stream.status !== 'success') return;
    const data = stream.data;
    if (streamUrl != null && data != null && errorReloadRef.current !== streamUrl) {
      errorReloadRef.current = streamUrl;
      void player
        .replaceAsync({ uri: streamUrl, headers: data.headers ?? undefined, contentType: data.contentType ?? 'auto' })
        .then(() => player.play())
        .catch(() => reportVideoFailure(error?.message));
      return;
    }
    reportVideoFailure(error?.message);
  });
  return () => sub.remove();
}

export function useStreamPlayback({
  player,
  stream,
  streamUrl,
  streamEpNumber,
  slug,
  networkOkRef,
}: StreamPlaybackInput): void {
  const lastSeekKey = useRef('');
  const loadedUrlRef = useRef<string | null>(null);
  const errorReloadRef = useRef<string | null>(null);
  const streamHeaders = stream.data?.headers ?? null;
  const streamContentType = stream.data?.contentType ?? 'auto';

  useEffect(() => {
    // A payload carrying a failed status belongs to the previous episode: loading
    // it would play the wrong media behind the error screen
    if (streamUrl == null || streamEpNumber == null || stream.status !== 'success') return;
    let cancelled = false;
    const run = async () => {
      // streamEpNumber settles with (or before) the stream, so the loaded media
      // always matches it: the saved-progress seek applies right after the load,
      // for the first episode and for every following one alike
      if (loadedUrlRef.current !== streamUrl) {
        loadedUrlRef.current = streamUrl;
        try {
          await player.replaceAsync({ uri: streamUrl, headers: streamHeaders ?? undefined, contentType: streamContentType });
        } catch (error) {
          loadedUrlRef.current = null;
          if (!cancelled) reportVideoFailure(error instanceof Error ? error.message : undefined);
          return;
        }
        if (cancelled) return;
      }
      const seekKey = `${slug}_${streamEpNumber}`;
      if (seekKey !== lastSeekKey.current) {
        lastSeekKey.current = seekKey;
        seekToSavedProgress(player, slug, streamEpNumber);
      }
      if (networkOkRef.current !== false) player.play();
    };
    void run();
    return () => { cancelled = true; };
  }, [streamUrl, streamHeaders, streamContentType, player, slug, streamEpNumber, stream.status, networkOkRef]);

  // Loading a new episode or failing stops the media the player still holds;
  // a new load also drops the loaded URL so the next success replaces it.
  // On error, skipping the replace would leave ExoPlayer terminal.
  useEffect(() => {
    if (stream.status !== 'error' && stream.status !== 'loading') return;
    player.pause();
    loadedUrlRef.current = null;
  }, [stream.status, player]);

  useEffect(
    () => attachStatusHandler(player, stream, streamUrl, errorReloadRef),
    [player, stream, streamUrl, streamHeaders, streamContentType],
  );
}
