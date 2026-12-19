import { MUTED_ICON } from "@/config/theme";
import { SERVER_LABELS } from "@/config/source";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { AnimatedPressable } from "@/components/ui/AnimatedPressable";
import { useSettingsStore } from "@/stores/settingsStore";
import Feather from "@expo/vector-icons/Feather";
import { Text, View } from "react-native";

const SERVER_OPTIONS = [
  { label: "Auto", value: null },
  { label: SERVER_LABELS.HLS, value: "HLS" },
  { label: SERVER_LABELS.Byse, value: "Byse" },
] as const;

export function PlaybackSection() {
  const preferredServer = useSettingsStore((s) => s.preferredServer);
  const setPreferredServer = useSettingsStore((s) => s.setPreferredServer);

  return (
    <View className="mt-8">
      <SectionTitle>Reproducción</SectionTitle>
      <View className="mb-3" />
      <View className="rounded-xl border border-neutral-800 bg-neutral-900 px-5 py-4">
        <View className="flex-row items-center">
          <Feather name="play" size={18} color={MUTED_ICON} style={{ marginRight: 12 }} />
          <View className="flex-1">
            <Text className="text-base font-medium text-white">Servidor preferido</Text>
            <Text className="mt-1 text-xs font-semibold tracking-wide text-neutral-400">
              Kuro suele ir más rápido
            </Text>
          </View>
        </View>
        <View className="mt-3 flex-row rounded-lg border border-neutral-800 bg-black p-1">
          {SERVER_OPTIONS.map((option) => {
            const active = preferredServer === option.value;
            return (
              <AnimatedPressable
                key={option.label}
                accessibilityLabel={`Servidor preferido ${option.label}`}
                accessibilityState={{ selected: active }}
                onPress={() => void setPreferredServer(option.value)}
                hapticFeedback={true}
                className={`flex-1 items-center justify-center py-2 rounded-md ${
                  active ? "bg-accent/20" : "bg-transparent"
                }`}
              >
                <Text
                  className={`text-sm font-semibold ${active ? "text-accent" : "text-neutral-400"}`}
                >
                  {option.label}
                </Text>
              </AnimatedPressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}
