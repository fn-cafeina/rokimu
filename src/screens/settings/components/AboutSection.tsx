import { MUTED_ICON } from '@/config/theme';
import { SectionTitle } from '@/components/ui/SectionTitle';
import Feather from '@expo/vector-icons/Feather';
import { Text, View } from 'react-native';

export function AboutSection({ version }: { version: string }) {
  return (
    <View className='mt-8'>
      <SectionTitle>Acerca de</SectionTitle>
      <View className='mb-3' />
      <View className='flex-row items-center px-5 py-4 rounded-xl border border-neutral-800 bg-neutral-900'>
        <Feather name='info' size={18} color={MUTED_ICON} style={{ marginRight: 12 }} />
        <View className='flex-1'>
          <Text className='text-base font-medium text-white'>Versión {version}</Text>
          <Text className='mt-1 text-xs font-semibold tracking-wide text-neutral-400'>Rokimu</Text>
        </View>
      </View>
    </View>
  );
}
