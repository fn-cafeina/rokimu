import { useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { Skeleton } from "@/components/ui/Skeleton";
import { calcCardWidth, CARD_WIDTH_CONFIG } from "@/utils/layout";

const ROW_GAP = 12;
const CONTENT_TOP = 4;
// mt-2.5 + two 14px title lines + the 6px gap between them
const TITLE_BLOCK = 10 + 14 + 6 + 14;

interface GridSkeletonProps {
  /** Fixed row count; when omitted the grid fills its parent with whole rows only. */
  rows?: number;
}

/** Mirrors the 3-column grid: cover, then the two title lines a card can take. Parent supplies px-5. */
export function GridSkeleton({ rows }: GridSkeletonProps) {
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = calcCardWidth(screenWidth);
  const cardHeight = cardWidth * 1.4;
  const rowHeight = cardHeight + TITLE_BLOCK;
  const [height, setHeight] = useState(0);

  // Partial rows get clipped by the tab bar, so the count is what fits whole
  const fitted = Math.max(0, Math.floor((height - CONTENT_TOP + ROW_GAP) / (rowHeight + ROW_GAP)));
  const count = rows ?? fitted;

  return (
    // pt-1 mirrors the grid's contentContainer paddingTop so the first row
    // lands where the real cards do
    <View className="flex-1 gap-3 pt-1" onLayout={(e) => { setHeight(e.nativeEvent.layout.height); }}>
      {Array.from({ length: count }).map((_, rowIdx) => (
        <View key={`row-${rowIdx}`} className="flex-row">
          {Array.from({ length: CARD_WIDTH_CONFIG.columns }).map((_, colIdx) => (
            <View key={`card-${rowIdx}-${colIdx}`} style={{ width: cardWidth + CARD_WIDTH_CONFIG.gap, paddingHorizontal: CARD_WIDTH_CONFIG.gap / 2 }}>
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
