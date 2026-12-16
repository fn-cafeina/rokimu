import { useEffect } from "react";
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming, Easing } from "react-native-reanimated";
import type { DimensionValue, ViewStyle } from "react-native";

interface SkeletonProps {
  width?: DimensionValue;
  height?: DimensionValue;
  borderRadius?: number;
  className?: string;
}

export function Skeleton({ width = "100%", height = 20, borderRadius = 8, className }: SkeletonProps) {
  // One pulse for every skeleton in the app: bright enough to read on black
  // and on a neutral-900 row, never a solid fill
  const opacity = useSharedValue(0.45);

  useEffect(() => {
    opacity.value = withRepeat(
      withTiming(1, { duration: 800, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
  }, [opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      className={`bg-neutral-800 ${className ?? ""}`}
      style={[{ width, height, borderRadius } as ViewStyle, animatedStyle]}
    />
  );
}
