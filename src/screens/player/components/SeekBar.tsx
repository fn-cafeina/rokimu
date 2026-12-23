import { ACCENT_COLOR } from '@/config/theme';
import Slider from '@react-native-community/slider';
import { useState } from 'react';
import { Text, View } from 'react-native';

interface SeekBarProps {
  currentTime: number;
  duration: number;
  loading: boolean;
  pendingSeek: number | null;
  onSeekStart: () => void;
  onSeekEnd: () => void;
  onSeekTo: (target: number) => void;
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
  currentTime,
  duration,
  loading,
  pendingSeek,
  onSeekStart,
  onSeekEnd,
  onSeekTo,
}: SeekBarProps) {
  const [slidingValue, setSlidingValue] = useState<number | null>(null);

  const displayTime = slidingValue ?? pendingSeek ?? currentTime;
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
            disabled={loading}
            onValueChange={(v) => {
              onSeekStart();
              setSlidingValue(v);
            }}
            onSlidingStart={() => {
              onSeekStart();
              setSlidingValue(pendingSeek ?? currentTime);
            }}
            onSlidingComplete={(v) => {
              setSlidingValue(null);
              if (!loading) {
                onSeekTo(v);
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
