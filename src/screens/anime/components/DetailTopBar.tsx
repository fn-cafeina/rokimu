import type { Anime } from '@/types';
import { useSavedStore } from '@/stores/savedStore';
import { ACCENT_COLOR } from '@/config/theme';
import Feather from '@expo/vector-icons/Feather';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';

interface DetailTopBarProps {
  anime: Anime | null;
  onBack: () => void;
  /** Title shown when the content scrolls past the header. */
  showTitle?: boolean;
}

/**
 * Pinned above the detail content so back and bookmark stay usable while the
 * skeleton is on screen, the way inkuru keeps its top bar.
 */
export function DetailTopBar({ anime, onBack, showTitle = false }: DetailTopBarProps) {
  const insets = useSafeAreaInsets();
  const saved = useSavedStore((s) => s.saved);
  const isSaved = anime != null && saved.some((item) => item.url === anime.url);

  return (
    <View
      className='flex-row items-center px-2 py-1'
      style={{
        paddingTop: insets.top,
        backgroundColor: showTitle ? 'rgba(0,0,0,0.92)' : 'transparent',
      }}
    >
      <AnimatedPressable
        onPress={onBack}
        accessibilityLabel='Volver'
        hitSlop={8}
        className='min-h-12 min-w-12 items-center justify-center rounded-full'
      >
        <Feather name='arrow-left' size={20} color='#FFFFFF' />
      </AnimatedPressable>
      <View className='flex-1 items-center px-2'>
        {showTitle && anime != null ? (
          <Text numberOfLines={1} className='text-base font-semibold text-white'>
            {anime.title}
          </Text>
        ) : null}
      </View>
      <AnimatedPressable
        disabled={anime == null && !isSaved}
        onPress={() => {
          if (anime == null) return;
          void useSavedStore.getState().toggleSaved({
            title: anime.title,
            image: anime.image,
            url: anime.url,
            status: anime.status,
          });
        }}
        accessibilityLabel={isSaved ? 'Quitar de la biblioteca' : 'Guardar en la biblioteca'}
        accessibilityState={{ selected: isSaved }}
        hitSlop={8}
        hapticFeedback={true}
        className='min-h-12 min-w-12 items-center justify-center rounded-full'
      >
        <Feather name='bookmark' size={20} color={isSaved ? ACCENT_COLOR : '#FFFFFF'} />
      </AnimatedPressable>
    </View>
  );
}
