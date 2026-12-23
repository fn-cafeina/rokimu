import { useAutoHide } from '@/hooks/useAutoHide';
import type { VideoPlayer } from 'expo-video';
import React, { useCallback, useEffect, useState } from 'react';
import { Animated, Pressable, View } from 'react-native';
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

  const showCountdown = nextEpisodeCountdown !== null;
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
