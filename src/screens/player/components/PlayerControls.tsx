import { ACCENT_COLOR } from '@/config/theme';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { useAutoHide } from '@/hooks/useAutoHide';
import Feather from '@expo/vector-icons/Feather';
import type { SkipInterval, SkipTimes } from '@/types';
import type { VideoPlayer } from 'expo-video';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { NextEpisodeCountdown } from './NextEpisodeCountdown';
import { PlayerTopBar } from './PlayerTopBar';
import { SeekBar } from './SeekBar';
import { TransportRow } from './TransportRow';
import { usePlayState } from './usePlayState';

interface PlayerControlsProps {
  player: VideoPlayer;
  animeTitle: string;
  episodeNumber: string;
  /** Opening/ending intervals for the episode on screen; null when unknown */
  skipTimes: SkipTimes | null;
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

interface ActiveSkip {
  label: string;
  end: number;
}

function findActiveSkip(
  skipTimes: SkipTimes | null,
  skippedEnds: number[],
  currentTime: number,
  duration: number,
): ActiveSkip | null {
  if (skipTimes == null) return null;
  const inWindow = (interval: SkipInterval, label: string): ActiveSkip | null => {
    if (skippedEnds.includes(interval.end)) return null;
    if (duration > 0 && interval.end > duration * 1.05) return null;
    if (currentTime < interval.start - 5 || currentTime >= interval.end) return null;
    return { label, end: interval.end };
  };
  return (skipTimes.op != null ? inWindow(skipTimes.op, 'Saltar opening') : null)
    ?? (skipTimes.ed != null ? inWindow(skipTimes.ed, 'Saltar ending') : null);
}

export function PlayerControls({
  player, animeTitle, episodeNumber, skipTimes,
  hasPrev, hasNext, loading, insetTop, nextEpisodeCountdown, nextEpisodeNumber,
  onPrev, onNext, onBack, onCancelNextEpisode, onConfirmNextEpisode,
}: PlayerControlsProps) {
  const { currentTime, duration, isPlaying } = usePlayState(player);

  const [visible, setVisible] = useState(true);
  const { restartTimer, clearTimer } = useAutoHide(visible, isPlaying, 3000, () => { setVisible(false); });
  const [fadeAnim] = useState(() => new Animated.Value(1));

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: visible ? 1 : 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [visible, fadeAnim]);

  // The active interval becomes a skip button a few seconds before its start;
  // an interval longer than the episode belongs to another cut and is dropped.
  // A used interval is recorded and never offered again for the episode: after
  // the seek the 0.5s time update would otherwise leave the button up for one
  // more tick, inviting a second tap back to the same point.
  const [skipped, setSkipped] = useState<{ key: string; ends: number[] }>({ key: '', ends: [] });
  const skipKey = skipTimes != null ? `${skipTimes.op?.start ?? -1}_${skipTimes.ed?.start ?? -1}` : '';
  const skippedEnds = useMemo(() => (skipped.key === skipKey ? skipped.ends : []), [skipped, skipKey]);
  const activeSkip = useMemo(
    () => findActiveSkip(skipTimes, skippedEnds, currentTime, duration),
    [skipTimes, currentTime, duration, skippedEnds],
  );

  const toggle = useCallback(() => {
    if (nextEpisodeCountdown !== null) return;
    setVisible((v) => !v);
    clearTimer();
  }, [clearTimer, nextEpisodeCountdown]);

  const seekBack = useCallback(() => {
    if (loading) return;
    // seekBy lets the player snap to a nearby keyframe instead of an exact frame
    player.seekBy(-10);
    restartTimer();
  }, [player, loading, restartTimer]);

  const seekForward = useCallback(() => {
    if (loading) return;
    player.seekBy(10);
    restartTimer();
  }, [player, loading, restartTimer]);

  const togglePlay = useCallback(() => {
    if (loading) return;
    if (player.playing) { player.pause(); } else { player.play(); }
    restartTimer();
  }, [player, loading, restartTimer]);

  const skipNow = useCallback(() => {
    if (activeSkip == null) return;
    // eslint-disable-next-line react-hooks/immutability -- expo-video player is a native imperative handle; seeking mutates it by design
    player.currentTime = activeSkip.end;
    setSkipped({ key: skipKey, ends: [...skippedEnds, activeSkip.end] });
    restartTimer();
  }, [activeSkip, player, restartTimer, skipKey, skippedEnds]);

  const showCountdown = nextEpisodeCountdown !== null;
  const interactive = visible ? 'box-none' : 'none';

  return (
    <View className='absolute inset-0' style={{ elevation: 10 }}>
      <Pressable className='absolute inset-0' onPress={toggle} />

      {!showCountdown ? (
        <>
          {activeSkip != null ? (
            <AnimatedPressable
              onPress={skipNow}
              className='absolute flex-row items-center gap-1.5 rounded-lg border border-neutral-700/80 px-3.5 py-2'
              style={{ right: 16, top: insetTop + 6, zIndex: 6, backgroundColor: 'rgba(23,23,23,0.85)' }}
            >
              <Feather name='skip-forward' size={13} color={ACCENT_COLOR} />
              <Text className='text-sm font-medium' style={{ color: ACCENT_COLOR }}>{activeSkip.label}</Text>
            </AnimatedPressable>
          ) : null}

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
              player={player}
              currentTime={currentTime}
              duration={duration}
              loading={loading}
              onSeekStart={clearTimer}
              onSeekEnd={restartTimer}
            />
          </Animated.View>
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
