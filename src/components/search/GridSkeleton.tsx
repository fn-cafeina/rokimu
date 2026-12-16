import { useWindowDimensions, View } from "react-native";
import { Skeleton } from "@/components/ui/Skeleton";
import { calcCardWidth, CARD_WIDTH_CONFIG } from "@/utils/layout";

/** Mirrors the 3-column grid: cover, then the two title lines a card can take. Parent supplies px-5. */
export function GridSkeleton({ rows = 3 }: { rows?: number }) {
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = calcCardWidth(screenWidth);
  const cardHeight = cardWidth * 1.4;

  return (
    // pt-1 mirrors the grid's contentContainer paddingTop so the first row
    // lands where the real cards do
    <View className="gap-3 pt-1">
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <View key={`row-${rowIdx}`} className="flex-row gap-3">
          {Array.from({ length: CARD_WIDTH_CONFIG.columns }).map((_, colIdx) => (
            <View key={`card-${rowIdx}-${colIdx}`} style={{ width: cardWidth }}>
              <Skeleton width={cardWidth} height={cardHeight} borderRadius={12} />
              {/* Both lines are the same title size: AnimeCard has no subtitle */}
              <View className="mt-2.5 gap-1.5">
                <Skeleton width="85%" height={14} borderRadius={4} />
                <Skeleton width="55%" height={14} borderRadius={4} />
              </View>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
