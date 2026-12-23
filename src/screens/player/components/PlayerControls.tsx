import { useAutoHide } from '@/hooks/useAutoHide';
import {
  SEEK_CONFIRM_SLACK_SECONDS,
  SEEK_DEBOUNCE_MS,
  SEEK_STEP_SECONDS,
} from '@/config/player';
import type { VideoPlayer } from 'expo-video';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, View } from 'react-native';
import { NextEpisodeCountdown } from './NextEpisodeCountdown';
import { PlayerTopBar } from './PlayerTopBar';
import { SeekBar } from './SeekBar';
import { TransportRow } from './TransportRow';
import { usePlayState } from './usePlayState';

interface PlayerControlsProps {
  player: VideoPlayer;
  animeTitle: string;
  episodeNumber: string;
  hasPrev: boolean;
  hasNext: boolean;
  loading: boolean;
  insetTop: number;
  nextEpisodeCountdown: number | null;
  nextEpisodeNumber: string | null;
  onPrev: () => void;
  onNext: () => void;
  onBack: () => void;
  onCancelNextEpisode: () => void;
  onConfirmNextEpisode: () => void;
}

export function PlayerControls({
  player, animeTitle, episodeNumber,
  hasPrev, hasNext, loading, insetTop, nextEpisodeCountdown, nextEpisodeNumber,
  onPrev, onNext, onBack, onCancelNextEpisode, onConfirmNextEpisode,
}: PlayerControlsProps) {
  const { currentTime, duration, isPlaying, isBuffering } = usePlayState(player);

  const [visible, setVisible] = useState(true);
  const { restartTimer, clearTimer } = useAutoHide(visible, isPlaying, 3000, () => { setVisible(false); });
  const [fadeAnim] = useState(() => new Animated.Value(1));

  // Seek target the UI already shows while the native player catches up. Rapid
  // taps accumulate on this target and one coalesced seek is applied.
  const [pendingSeek, setPendingSeek] = useState<number | null>(null);
  const seekTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  let activePendingSeek = pendingSeek;
  if (pendingSeek != null && Math.abs(currentTime - pendingSeek) <= SEEK_CONFIRM_SLACK_SECONDS) {
    activePendingSeek = null;
    setPendingSeek(null);
  }
  if (loading && pendingSeek != null) {
    activePendingSeek = null;
    setPendingSeek(null);
  }

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: visible ? 1 : 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [visible, fadeAnim]);

  const queueSeek = useCallback((target: number) => {
    const max = duration > 0 ? duration : 0;
    const clamped = max > 0 ? Math.min(Math.max(0, target), max) : Math.max(0, target);
    setPendingSeek(clamped);
    if (seekTimerRef.current) clearTimeout(seekTimerRef.current);
    seekTimerRef.current = setTimeout(() => {
      seekTimerRef.current = undefined;
      player.currentTime = clamped;
    }, SEEK_DEBOUNCE_MS);
  }, [player, duration]);

  useEffect(() => {
    if (!loading || !seekTimerRef.current) return;
    clearTimeout(seekTimerRef.current);
    seekTimerRef.current = undefined;
  }, [loading]);

  useEffect(() => () => {
    if (seekTimerRef.current) clearTimeout(seekTimerRef.current);
  }, []);

  const toggle = useCallback(() => {
    if (nextEpisodeCountdown !== null) return;
    setVisible((v) => !v);
    clearTimer();
  }, [clearTimer, nextEpisodeCountdown]);

  const seekBack = useCallback(() => {
    if (loading) return;
    queueSeek((activePendingSeek ?? player.currentTime) - SEEK_STEP_SECONDS);
    restartTimer();
  }, [player, loading, restartTimer, queueSeek, activePendingSeek]);

  const seekForward = useCallback(() => {
    if (loading) return;
    queueSeek((activePendingSeek ?? player.currentTime) + SEEK_STEP_SECONDS);
    restartTimer();
  }, [player, loading, restartTimer, queueSeek, activePendingSeek]);

  const togglePlay = useCallback(() => {
    if (loading) return;
    if (player.playing) { player.pause(); } else { player.play(); }
    restartTimer();
  }, [player, loading, restartTimer]);

  const showCountdown = nextEpisodeCountdown !== null;
  const showBuffering = !loading && !showCountdown && (isBuffering || activePendingSeek != null);
  const interactive = visible ? 'box-none' : 'none';

  return (
    <View className='absolute inset-0' style={{ elevation: 10 }}>
      <Pressable className='absolute inset-0' onPress={toggle} />

      {!showCountdown ? (
        <>
          <Animated.View
            className='absolute inset-0'
            pointerEvents={interactive}
            style={{ opacity: fadeAnim }}
          >
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 1, elevation: 1 }} pointerEvents='none' />

            <View className='absolute inset-0' pointerEvents='box-none' style={{ zIndex: 2 }}>
              <View className='flex-1'>
                <PlayerTopBar
                  animeTitle={animeTitle}
                  episodeNumber={episodeNumber}
                  insetTop={insetTop}
                  onBack={onBack}
                />
                <TransportRow
                  isPlaying={isPlaying}
                  loading={loading}
                  hasPrev={hasPrev}
                  hasNext={hasNext}
                  onPrev={onPrev}
                  onNext={onNext}
                  onSeekBack={seekBack}
                  onSeekForward={seekForward}
                  onTogglePlay={togglePlay}
                />
              </View>
            </View>
          </Animated.View>

          <Animated.View
            className='absolute bottom-0 left-0 right-0'
            style={{ opacity: fadeAnim, zIndex: 3 }}
            pointerEvents={interactive}
          >
            <SeekBar
              currentTime={currentTime}
              duration={duration}
              loading={loading}
              pendingSeek={activePendingSeek}
              onSeekStart={clearTimer}
              onSeekEnd={restartTimer}
              onSeekTo={queueSeek}
            />
          </Animated.View>

          {showBuffering ? (
            <View className='absolute inset-0 items-center justify-center' pointerEvents='none' style={{ zIndex: 4 }}>
              <ActivityIndicator size='large' color='white' />
            </View>
          ) : null}
        </>
      ) : null}

      {showCountdown ? (
        <NextEpisodeCountdown
          countdown={nextEpisodeCountdown ?? 0}
          episodeNumber={nextEpisodeNumber}
          onCancel={onCancelNextEpisode}
          onConfirm={onConfirmNextEpisode}
        />
      ) : null}
    </View>
  );
}
