import { useUpdateStore } from "@/stores/updateStore";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TAB_BAR_OFFSET } from "@/utils/layout";
import { AboutSection } from "./components/AboutSection";
import { DownloadsSection } from "./components/DownloadsSection";
import { PlaybackSection } from "./components/PlaybackSection";
import { UpdateSection } from "./components/UpdateSection";

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const [viewportHeight, setViewportHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const currentVersion = useUpdateStore((s) => s.currentVersion);

  // The floating tab bar overlaps the bottom of the list. Reserve its height
  // only when the content needs it, and switch scrolling off when the whole
  // list already fits: a short screen must not drag over empty space.
  const clearance = TAB_BAR_OFFSET + insets.bottom;
  const fits = viewportHeight > 0 && contentHeight <= viewportHeight;
  const appVersion = currentVersion ?? "—";

  return (
    <View className="flex-1 bg-black" style={{ paddingTop: insets.top + 16 }}>
      <ScrollView
        className="flex-1"
        scrollEnabled={!fits}
        onLayout={(e) => setViewportHeight(e.nativeEvent.layout.height)}
        onContentSizeChange={(_w, h) => setContentHeight(h)}
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: 20,
          paddingBottom: fits ? 0 : clearance,
        }}
      >
        <View className="pb-6">
          <UpdateSection />
          <DownloadsSection />
          <PlaybackSection />
          <AboutSection version={appVersion} />
        </View>
      </ScrollView>
    </View>
  );
}
