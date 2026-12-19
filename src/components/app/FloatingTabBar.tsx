import { ACCENT_COLOR } from '@/config/theme';
import Feather from '@expo/vector-icons/Feather';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUpdateStore } from '@/stores/updateStore';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';

type FloatingTabBarProps = BottomTabBarProps;

const ICONS: Record<string, keyof typeof Feather.glyphMap> = {
  library: 'bookmark',
  search: 'compass',
  settings: 'settings',
};

const LABELS: Record<string, string> = {
  library: 'Biblioteca',
  search: 'Explorar',
  settings: 'Ajustes',
};

export function FloatingTabBar({
  state,
  emitter,
  navigateToTab,
}: FloatingTabBarProps) {
  const insets = useSafeAreaInsets();
  const updateAvailable = useUpdateStore((state) => state.check.data?.updateAvailable ?? null);
  const updateCheckEnabled = useUpdateStore((state) => state.updateCheckEnabled);

  // Always on screen: the screens reserve TAB_BAR_OFFSET at the bottom of their
  // scroll content, so the bar never sits on top of a card
  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        alignItems: 'center',
        justifyContent: 'center',
        bottom: insets.bottom + 16,
      }}
      pointerEvents='box-none'
    >
      <View
        className='flex-row items-center justify-center rounded-xl px-4 py-2 gap-4 bg-neutral-900'
        style={{ elevation: 8 }}
      >
        {state.routes.map((route, index) => {
          const isFocused = state.index === index;

          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });

            if (!isFocused && !event.defaultPrevented) {
              navigateToTab(route.key);
            }
          };

          const iconName = ICONS[route.name];
          const color = isFocused
            ? ACCENT_COLOR
            : '#a3a3a3';

          return (
            <AnimatedPressable
              key={route.key}
              onPress={onPress}
              className='w-11 h-11 rounded-lg items-center justify-center'
              accessibilityLabel={LABELS[route.name]}
              accessibilityRole='button'
            >
              {route.name === 'settings' ? (
                <View className='relative'>
                  <Feather name={iconName} size={20} color={color} />
                  {updateCheckEnabled && updateAvailable != null ? (
                    <View className='absolute -top-1 -right-1 w-1.5 h-1.5 rounded-full bg-purple-400' />
                  ) : null}
                </View>
              ) : (
                <Feather name={iconName} size={20} color={color} />
              )}
            </AnimatedPressable>
          );
        })}
      </View>
    </View>
  );
}


