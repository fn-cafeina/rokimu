import { ACCENT_COLOR } from "@/config/theme";
import { RefreshControl } from "react-native";

// The default RefreshControl ignores the theme: white circle, dark arrow.
// Android-only app, so iOS tintColor is not needed.
export function AppRefreshControl({
  refreshing,
  onRefresh,
}: {
  refreshing: boolean;
  onRefresh: () => void;
}) {
  return (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      colors={[ACCENT_COLOR]}
      progressBackgroundColor="#171717"
    />
  );
}
