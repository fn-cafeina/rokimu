import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import Feather from '@expo/vector-icons/Feather';
import { memo } from 'react';
import { ActivityIndicator, View } from 'react-native';

const BTN = 'rounded-full justify-center items-center bg-white/10';

interface TransportRowProps {
  isPlaying: boolean;
  loading: boolean;
  buffering: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSeekBack: () => void;
  onSeekForward: () => void;
  onTogglePlay: () => void;
}

export const TransportRow = memo(function TransportRow({
  isPlaying,
  loading,
  buffering,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onSeekBack,
  onSeekForward,
  onTogglePlay,
}: TransportRowProps) {
  return (
    <View className='flex-1 justify-center items-center'>
      <View className='flex-row items-center justify-center gap-6 px-8'>
        <AnimatedPressable onPress={onPrev} disabled={!hasPrev || loading} className={`${BTN} w-12 h-12`}>
          <Feather name='skip-back' size={22} color='white' style={(!hasPrev || loading) ? { opacity: 0.4 } : undefined} />
        </AnimatedPressable>

        <AnimatedPressable onPress={onSeekBack} disabled={loading} debounceMs={0} className={`${BTN} w-12 h-12`}>
          <Feather name='rotate-ccw' size={22} color='white' style={loading ? { opacity: 0.4 } : undefined} />
        </AnimatedPressable>

        <AnimatedPressable onPress={onTogglePlay} disabled={loading} className={`${BTN} w-16 h-16`}>
          {loading || buffering ? (
            <ActivityIndicator size='large' color='white' />
          ) : (
            <Feather
              name={isPlaying ? 'pause' : 'play'}
              size={28}
              color='white'
              style={{ paddingLeft: isPlaying ? 0 : 2 }}
            />
          )}
        </AnimatedPressable>

        <AnimatedPressable onPress={onSeekForward} disabled={loading} debounceMs={0} className={`${BTN} w-12 h-12`}>
          <Feather name='rotate-cw' size={22} color='white' style={loading ? { opacity: 0.4 } : undefined} />
        </AnimatedPressable>

        <AnimatedPressable onPress={onNext} disabled={!hasNext || loading} className={`${BTN} w-12 h-12`}>
          <Feather name='skip-forward' size={22} color='white' style={(!hasNext || loading) ? { opacity: 0.4 } : undefined} />
        </AnimatedPressable>
      </View>
    </View>
  );
});
