import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { ErrorState } from '@/components/ui/ErrorState';
import { PlayerControls } from '@/screens/player/components/PlayerControls';
import { orderEpisodes } from '@/hooks/episodePagination';
import { useAnimeDetail } from '@/hooks/useAnimeDetail';
import { useEpisodeNavigation } from '@/hooks/useEpisodeNavigation';
import {
  FORWARD_BUFFER_SECONDS,
  MAX_BUFFER_BYTES,
  SEEK_TOLERANCE_SECONDS,
} from '@/config/player';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { usePlayerStore } from '@/stores/playerStore';
import { setupImmersiveMode, cleanupImmersiveMode } from '@/services/playerUI';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useLocalSearchParams, router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStreamPlayback } from './useStreamPlayback';
import { useProgressSaving } from './useProgressSaving';
import { useNextEpisodeCountdown } from './useNextEpisodeCountdown';

function PlayerContent() {
  const params = useLocalSearchParams<{ slug?: string; number?: string; title?: string; image?: string }>();
  const slug = params.slug ?? '';
  const number = params.number ?? '';
  const title = params.title ?? '';
  const image = params.image ?? '';
  const insets = useSafeAreaInsets();

  const stream = usePlayerStore((s) => s.stream);
  const streamEpNumber = usePlayerStore((s) => s.streamEpisodeNumber);
  const clearStream = usePlayerStore((s) => s.reset);
  const streamUrl = stream.data?.url ?? null;
  const { anime } = useAnimeDetail(slug);
  const { isInternetReachable: networkOk } = useNetworkStatus();
  const networkOkRef = useRef<boolean | null>(null);
  useEffect(() => {
    networkOkRef.current = networkOk;
  }, [networkOk]);
  const prevNetworkOk = useRef<boolean | null>(null);
  const saveProgressRef = useRef<() => void>(() => {});

  const player = useVideoPlayer(null, (instance) => {
    instance.loop = false;
    // Enough forward buffer for short skips without letting high-bitrate streams
    // allocate unbounded memory
    instance.bufferOptions = {
      preferredForwardBufferDuration: FORWARD_BUFFER_SECONDS,
      maxBufferBytes: MAX_BUFFER_BYTES,
      prioritizeTimeOverSizeThreshold: false,
    };
    // HLS sync points are segment starts (~6-10s apart); a few seconds of slack
    // snaps to them without the 10s window shifting every seek far off target
    instance.seekTolerance = {
      toleranceBefore: SEEK_TOLERANCE_SECONDS,
      toleranceAfter: SEEK_TOLERANCE_SECONDS,
    };
    // Drives the progress bar; polling the player from JS re-rendered the whole
    // screen four times a second for the same value
    instance.timeUpdateEventInterval = 0.5;
  });

  useEffect(() => {
    const prev = prevNetworkOk.current;
    prevNetworkOk.current = networkOk;
    if (prev !== false && networkOk === false) {
      saveProgressRef.current();
      player.pause();
    }
  }, [networkOk, player]);

  const { resolveAndPlay, loading, currentEpNumber, setCurrentEpNumber } = useEpisodeNavigation(player, title, image);

  useEffect(() => { setCurrentEpNumber(number); }, [number, setCurrentEpNumber]);

  useEffect(() => {
    // setupImmersiveMode rethrows after logging; a lock failure must not leave
    // an unhandled rejection behind
    void setupImmersiveMode().catch(() => {});
    return () => {
      void cleanupImmersiveMode();
      void clearStream();
    };
  }, [clearStream]);

  const episodesData = anime?.episodes;
  const episodes = useMemo(() => (episodesData ? orderEpisodes(episodesData) : []), [episodesData]);
  const currentIdx = useMemo(() => episodes.findIndex((e) => e.number === currentEpNumber), [episodes, currentEpNumber]);
  const prevEpisode = useMemo(() => (currentIdx < 1 ? null : episodes[currentIdx - 1]), [episodes, currentIdx]);
  const nextEpisode = useMemo(() => (currentIdx < 0 || currentIdx >= episodes.length - 1 ? null : episodes[currentIdx + 1]), [episodes, currentIdx]);

  const {
    nextEpisodeCountdown,
    startNextEpisodeCountdown,
    confirmNextEpisode,
    cancelNextEpisode,
  } = useNextEpisodeCountdown({ nextEpisode, slug, currentEpNumber, resolveAndPlay, saveProgressRef });

  const handlePrev = useCallback(() => { if (prevEpisode) void resolveAndPlay(slug, prevEpisode); }, [prevEpisode, slug, resolveAndPlay]);
  const handleNext = useCallback(() => { if (nextEpisode) void resolveAndPlay(slug, nextEpisode); }, [nextEpisode, slug, resolveAndPlay]);
  const handleBack = useCallback(() => router.back(), []);

  useStreamPlayback({ player, stream, streamUrl, streamEpNumber, slug, networkOkRef });
  useProgressSaving({ player, slug, title, image, currentEpNumber, streamUrl, streamStatus: stream.status, saveProgressRef });

  const hasPlayedRef = useRef(false);

  useEffect(() => {
    const sub = player.addListener('playingChange', ({ isPlaying: playing }) => {
      if (playing) hasPlayedRef.current = true;
    });
    return () => { sub.remove(); };
  }, [player]);

  useEffect(() => {
    const sub = player.addListener('playToEnd', () => {
      if (nextEpisode && hasPlayedRef.current) {
        hasPlayedRef.current = false;
        startNextEpisodeCountdown();
      }
    });
    return () => { sub.remove(); };
  }, [player, nextEpisode, startNextEpisodeCountdown]);

  // A failed stream resolution is a real failure: show it honestly with a
  // retry that re-runs the full servers + stream path. The VideoView stays
  // mounted: replacing it with a new one on Android leaves a reused player
  // playing audio against a black surface.
  const retryNumber = currentEpNumber || number;

  return (
    <View className='flex-1 bg-black'>
      <StatusBar hidden />
      <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit='contain' />
      {stream.status === 'error' ? (
        <View className='absolute inset-0 bg-black' style={{ elevation: 10 }}>
          <ErrorState
            error={stream.error}
            onRetry={() => {
              if (retryNumber) void resolveAndPlay(slug, { number: retryNumber });
            }}
          />
        </View>
      ) : (
        <PlayerControls
          player={player}
          animeTitle={title}
          episodeNumber={currentEpNumber}
          hasPrev={prevEpisode != null}
          hasNext={nextEpisode != null}
          loading={loading || streamUrl == null}
          insetTop={insets.top}
          nextEpisodeCountdown={nextEpisodeCountdown}
          nextEpisodeNumber={nextEpisode?.number ?? null}
          onPrev={handlePrev}
          onNext={handleNext}
          onBack={handleBack}
          onCancelNextEpisode={cancelNextEpisode}
          onConfirmNextEpisode={confirmNextEpisode}
        />
      )}
    </View>
  );
}

export default function NativePlayer() {
  return (
    <ErrorBoundary>
      <PlayerContent />
    </ErrorBoundary>
  );
}
