import { ACCENT_COLOR } from '@/config/theme';
import Slider from '@react-native-community/slider';
import type { VideoPlayer } from 'expo-video';
import { useState } from 'react';
import { Text, View } from 'react-native';

interface SeekBarProps {
  player: VideoPlayer;
  currentTime: number;
  duration: number;
  loading: boolean;
  onSeekStart: () => void;
  onSeekEnd: () => void;
}

export function formatTime(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function SeekBar({
  player,
  currentTime,
  duration,
  loading,
  onSeekStart,
  onSeekEnd,
}: SeekBarProps) {
  const [slidingValue, setSlidingValue] = useState<number | null>(null);
  const [pendingSeek, setPendingSeek] = useState<{ target: number; from: number } | null>(null);

  // Render-phase latch: once playback reaches the target, or lands elsewhere
  // (a keyframe snap can put it seconds away), hand control back to playback.
  if (
    pendingSeek != null
    && (Math.abs(currentTime - pendingSeek.target) <= 1.5
      || Math.abs(currentTime - pendingSeek.from) > 0.5)
  ) {
    setPendingSeek(null);
  }

  const displayTime = slidingValue ?? pendingSeek?.target ?? currentTime;
  const isSliding = slidingValue != null;

  return (
    <View className='px-4 pb-6 pt-3'>
      <View className='flex-row items-center gap-2'>
        <Text className={`text-xs text-right ${isSliding ? 'text-accent' : 'text-white'}`}>
          {formatTime(displayTime)}
        </Text>

        <View className='flex-1'>
          <Slider
            style={{ width: '100%', height: 20, opacity: duration > 0 ? 1 : 0 }}
            minimumValue={0}
            maximumValue={duration > 0 ? duration : 1}
            value={displayTime}
            onValueChange={(v) => {
              onSeekStart();
              setSlidingValue(v);
            }}
            onSlidingStart={() => {
              onSeekStart();
              setSlidingValue(player.currentTime);
            }}
            onSlidingComplete={(v) => {
              if (!loading) {
                // eslint-disable-next-line react-hooks/immutability -- expo-video player is a native imperative handle; seeking mutates it by design
                player.currentTime = v;
                setPendingSeek({ target: v, from: currentTime });
                setSlidingValue(null);
                onSeekEnd();
              }
            }}
            minimumTrackTintColor={ACCENT_COLOR}
            maximumTrackTintColor='rgba(255,255,255,0.25)'
            thumbTintColor={ACCENT_COLOR}
          />
        </View>

        <Text className='text-white text-xs'>
          {formatTime(duration)}
        </Text>
      </View>
    </View>
  );
}
