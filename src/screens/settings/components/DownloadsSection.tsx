import { MUTED_ICON } from '@/config/theme';
import { SectionTitle } from '@/components/ui/SectionTitle';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import {
  useDownloadsStore,
  MIN_DOWNLOAD_CONCURRENCY,
  MAX_DOWNLOAD_CONCURRENCY,
} from '@/stores/downloadsStore';
import Feather from '@expo/vector-icons/Feather';
import { Text, View } from 'react-native';

export function DownloadsSection() {
  const concurrency = useDownloadsStore((s) => s.concurrency);
  const setConcurrency = useDownloadsStore((s) => s.setConcurrency);
  const canDecrease = concurrency > MIN_DOWNLOAD_CONCURRENCY;
  const canIncrease = concurrency < MAX_DOWNLOAD_CONCURRENCY;

  return (
    <View className='mt-8'>
      <SectionTitle>Descargas</SectionTitle>
      <View className='mb-3' />
      <View className='flex-row items-center px-5 py-4 rounded-xl border border-neutral-800 bg-neutral-900'>
        <Feather name='layers' size={18} color={MUTED_ICON} style={{ marginRight: 12 }} />
        <View className='flex-1'>
          <Text className='text-base font-medium text-white'>Simultáneas</Text>
          <Text className='mt-1 text-xs font-semibold tracking-wide text-neutral-400'>
            Episodios a la vez
          </Text>
        </View>
        <View className='flex-row items-center'>
          <AnimatedPressable
            accessibilityLabel='Disminuir descargas simultáneas'
            accessibilityState={{ disabled: !canDecrease }}
            disabled={!canDecrease}
            hitSlop={6}
            hapticFeedback={true}
            debounceMs={0}
            onPress={() => void setConcurrency(concurrency - 1)}
            className='min-h-8 min-w-8 items-center justify-center'
          >
            <Feather
              name='minus'
              size={18}
              color={canDecrease ? MUTED_ICON : '#404040'}
            />
          </AnimatedPressable>
          <Text className='w-8 text-center text-base font-semibold text-white'>{concurrency}</Text>
          <AnimatedPressable
            accessibilityLabel='Aumentar descargas simultáneas'
            accessibilityState={{ disabled: !canIncrease }}
            disabled={!canIncrease}
            hitSlop={6}
            hapticFeedback={true}
            debounceMs={0}
            onPress={() => void setConcurrency(concurrency + 1)}
            className='min-h-8 min-w-8 items-center justify-center'
          >
            <Feather
              name='plus'
              size={18}
              color={canIncrease ? MUTED_ICON : '#404040'}
            />
          </AnimatedPressable>
        </View>
      </View>
    </View>
  );
}
