import { ACCENT_COLOR } from "@/config/theme";
import { RefreshControl } from "react-native";

// The default RefreshControl ignores the theme: white circle, dark arrow.
// Android-only app, so iOS tintColor is not needed.
// Forwards every prop: FlashList and react-native-gesture-handler inject
// extra ones (progressViewOffset, block) that must reach the native control.
export function AppRefreshControl(props: React.ComponentProps<typeof RefreshControl>) {
  return (
    <RefreshControl
      colors={[ACCENT_COLOR]}
      progressBackgroundColor="#171717"
      {...props}
    />
  );
}
