import { NEXT_EPISODE_COUNTDOWN_SECONDS } from "@/config/player";
import { AnimatedPressable } from "@/components/ui/AnimatedPressable";
import { Text, View } from "react-native";

interface NextEpisodeCountdownProps {
  countdown: number;
  episodeNumber: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function NextEpisodeCountdown({
  countdown,
  episodeNumber,
  onCancel,
  onConfirm,
}: NextEpisodeCountdownProps) {
  return (
    <View className="absolute inset-0" style={{ zIndex: 20, elevation: 20, backgroundColor: "rgba(0,0,0,0.85)" }}>
      <View className="flex-1 items-center justify-center">
        <View className="w-72 bg-neutral-900 rounded-lg border border-neutral-800 overflow-hidden">
          <View className="px-5 pt-5 pb-4 items-center gap-3">
            <Text className="text-[11px] font-medium text-neutral-400 uppercase tracking-widest">
              Siguiente episodio
            </Text>
            {episodeNumber != null ? (
              <Text className="text-neutral-200 text-base font-semibold">
                Episodio {episodeNumber}
              </Text>
            ) : null}
            <View className="w-full h-1 bg-neutral-800 rounded-full overflow-hidden">
              <View
                className="h-full bg-accent rounded-full"
                style={{ width: `${(countdown / NEXT_EPISODE_COUNTDOWN_SECONDS) * 100}%` }}
              />
            </View>
          </View>
          <View className="flex-row border-t border-neutral-800">
            <AnimatedPressable
              onPress={onCancel}
              className="flex-1 py-3 items-center"
              hitSlop={8}
            >
              <Text className="text-sm text-neutral-300">Cancelar</Text>
            </AnimatedPressable>
            <View className="w-px bg-neutral-800" />
            <AnimatedPressable
              onPress={onConfirm}
              className="flex-1 py-3 items-center"
              hitSlop={8}
            >
              <Text className="text-sm text-accent font-medium">Saltar ahora</Text>
            </AnimatedPressable>
          </View>
        </View>
      </View>
    </View>
  );
}
