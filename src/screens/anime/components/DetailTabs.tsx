import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { Text, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

export type DetailTab = 'resumen' | 'episodios' | 'relacionados';

interface DetailTabsProps {
  active: DetailTab;
  onSelect: (tab: DetailTab) => void;
  showRelated: boolean;
  scrollY: SharedValue<number>;
}

const TABS: { key: DetailTab; label: string }[] = [
  { key: 'resumen', label: 'Resumen' },
  { key: 'episodios', label: 'Episodios' },
  { key: 'relacionados', label: 'Relacionados' },
];

export const DETAIL_TABS_HEIGHT = 44;

/** Section switcher pinned under the top bar; the background fades in on scroll. */
export function DetailTabs({ active, onSelect, showRelated, scrollY }: DetailTabsProps) {
  const backgroundStyle = useAnimatedStyle(() => {
    const opacity = interpolate(scrollY.value, [40, 90], [0, 0.92], Extrapolation.CLAMP);
    return { backgroundColor: `rgba(0,0,0,${opacity})` };
  });

  return (
    <Animated.View style={backgroundStyle}>
      <View className='h-11 flex-row items-center px-3'>
        {TABS.filter((tab) => tab.key !== 'relacionados' || showRelated).map((tab) => {
          const isActive = tab.key === active;
          return (
            <AnimatedPressable
              key={tab.key}
              accessibilityRole='tab'
              accessibilityState={{ selected: isActive }}
              onPress={() => onSelect(tab.key)}
              className='flex-1 items-center justify-center py-1'
            >
              <View className={`rounded-full px-3 py-1.5 ${isActive ? 'bg-accent/15' : ''}`}>
                <Text
                  className={`text-[13px] font-semibold ${isActive ? 'text-accent' : 'text-neutral-400'}`}
                >
                  {tab.label}
                </Text>
              </View>
            </AnimatedPressable>
          );
        })}
      </View>
    </Animated.View>
  );
}
