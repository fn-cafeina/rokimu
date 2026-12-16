import { useEffect } from "react";
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming, Easing } from "react-native-reanimated";
import type { DimensionValue, ViewStyle } from "react-native";

interface SkeletonProps {
  width?: DimensionValue;
  height?: DimensionValue;
  borderRadius?: number;
  className?: string;
  /** Tailwind bg class; darker tones for bones sitting on filled cards. */
  color?: string;
}

export function Skeleton({ width = "100%", height = 20, borderRadius = 8, className, color = "bg-neutral-800" }: SkeletonProps) {
  // Peaks at neutral-900 over black: the tone every other placeholder surface
  // in the app already uses, so bones never read brighter than real cards
  const opacity = useSharedValue(0.2);

  useEffect(() => {
    opacity.value = withRepeat(
      withTiming(0.6, { duration: 800, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
  }, [opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      className={`${color} ${className ?? ""}`}
      style={[{ width, height, borderRadius } as ViewStyle, animatedStyle]}
    />
  );
}
