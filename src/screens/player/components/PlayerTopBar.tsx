import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import Feather from '@expo/vector-icons/Feather';
import { memo } from 'react';
import { Text, View } from 'react-native';

interface PlayerTopBarProps {
  animeTitle: string;
  episodeNumber: string;
  insetTop: number;
  onBack: () => void;
}

export const PlayerTopBar = memo(function PlayerTopBar({ animeTitle, episodeNumber, insetTop, onBack }: PlayerTopBarProps) {
  return (
    <View className='absolute top-0 left-0 right-0 flex-row items-start px-4' style={{ paddingTop: insetTop + 8, zIndex: 10 }}>
      <AnimatedPressable onPress={onBack} hitSlop={8} style={{ paddingTop: 2 }}>
        <Feather name='chevron-left' size={24} color='white' />
      </AnimatedPressable>
      <View className='ml-3 flex-1'>
        <Text className='text-white font-semibold text-sm' numberOfLines={1}>{animeTitle}</Text>
        <Text className='text-neutral-400 text-xs'>Episodio {episodeNumber}</Text>
      </View>
    </View>
  );
});
