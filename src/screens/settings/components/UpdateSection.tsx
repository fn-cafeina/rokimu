import { ACCENT_COLOR, MUTED_ICON } from "@/config/theme";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { AnimatedPressable } from "@/components/ui/AnimatedPressable";
import { useUpdateStore, UPDATE_CHECK_RESOURCE_KEY } from "@/stores/updateStore";
import { isLoadingFor } from "@/utils/resource";
import Feather from "@expo/vector-icons/Feather";
import { useCallback } from "react";
import { Linking, Switch, Text, View } from "react-native";

function formatLastCheck(at: number): string {
  const date = new Date(at);
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay ? time : `${pad(date.getDate())}/${pad(date.getMonth() + 1)} ${time}`;
}

interface StatusInfo {
  text: string;
  tone: string;
}

function statusLine(input: {
  checkingForUpdates: boolean;
  lastCheckError: string | null;
  updateAvailable: string | null;
  checkSettled: boolean;
  lastCheckedAt: number | null;
}): StatusInfo | null {
  const { checkingForUpdates, lastCheckError, updateAvailable, checkSettled, lastCheckedAt } = input;
  if (checkingForUpdates) return { text: "Buscando...", tone: "text-neutral-500" };
  if (lastCheckError != null) return { text: lastCheckError, tone: "text-red-400/70" };
  if (updateAvailable != null) return { text: `v${updateAvailable} disponible`, tone: "text-accent" };
  if (checkSettled) return { text: "Estás al día", tone: "text-emerald-400" };
  if (lastCheckedAt != null) {
    return { text: `Última búsqueda: ${formatLastCheck(lastCheckedAt)}`, tone: "text-neutral-500" };
  }
  return null;
}

export function UpdateSection() {
  const updateCheckEnabled = useUpdateStore((s) => s.updateCheckEnabled);
  const setUpdateCheckEnabled = useUpdateStore((s) => s.setUpdateCheckEnabled);
  const updateAvailable = useUpdateStore((s) => s.check.data?.updateAvailable ?? null);
  const checkSettled = useUpdateStore((s) => s.check.status === "success");
  const lastCheckedAt = useUpdateStore((s) => s.lastCheckedAt);
  const checkingForUpdates = useUpdateStore((s) => isLoadingFor(s.check, UPDATE_CHECK_RESOURCE_KEY));
  const lastCheckError = useUpdateStore((s) =>
    s.check.status === "error" && s.check.key === UPDATE_CHECK_RESOURCE_KEY
      ? s.check.error?.message ?? null
      : null,
  );
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates);
  const apkUrl = useUpdateStore((s) => s.check.data?.apkUrl ?? null);
  const startUpdate = useUpdateStore((s) => s.startUpdate);

  const handleManualCheck = useCallback(() => {
    void checkForUpdates(true);
  }, [checkForUpdates]);

  const handleDownloadUpdate = useCallback(() => {
    if (apkUrl != null) {
      startUpdate();
      return;
    }
    // Fallback: release without an APK asset, open the download page
    void Linking.openURL("https://github.com/fn-cafeina/rokimu/releases");
  }, [apkUrl, startUpdate]);

  const status = statusLine({ checkingForUpdates, lastCheckError, updateAvailable, checkSettled, lastCheckedAt });
  const actionAvailable = !checkingForUpdates && lastCheckError == null && updateAvailable != null;

  return (
    <View>
      <SectionTitle>Actualizaciones</SectionTitle>
      <View className="mb-3" />
      <View className="rounded-xl border border-neutral-800 bg-neutral-900 overflow-hidden">
        <View className="flex-row items-center px-5 py-4">
          <Feather name="bell" size={18} color={MUTED_ICON} style={{ marginRight: 12 }} />
          <View className="flex-1">
            <Text className="text-base font-medium text-white">
              Buscar actualizaciones
            </Text>
            <Text className="mt-1 text-xs font-semibold tracking-wide text-neutral-400">
              Al iniciar la app
            </Text>
          </View>
          <Switch
            value={updateCheckEnabled}
            onValueChange={(v) => { void setUpdateCheckEnabled(v); }}
            trackColor={{ false: "#404040", true: ACCENT_COLOR }}
            thumbColor="#FFFFFF"
          />
        </View>
        <View className="h-px bg-neutral-800" />
        <AnimatedPressable
          onPress={updateAvailable != null ? handleDownloadUpdate : handleManualCheck}
          disabled={checkingForUpdates}
          hapticFeedback={!checkingForUpdates}
          className="flex-row items-center px-5 py-4"
          style={{ opacity: checkingForUpdates ? 0.5 : 1 }}
        >
          <Feather name="download" size={18} color={ACCENT_COLOR} style={{ marginRight: 12 }} />
          <View className="flex-1 min-w-0">
            <Text className="text-base font-medium text-white">
              Buscar actualización
            </Text>
            <View className="h-[18px] justify-center mt-0.5">
              {status != null ? (
                <Text className={`text-xs font-semibold tracking-wide ${status.tone}`}>
                  {status.text}
                </Text>
              ) : null}
            </View>
          </View>
          {actionAvailable ? (
            <AnimatedPressable
              onPress={handleDownloadUpdate}
              className="flex-row items-center gap-1 ml-auto flex-shrink-0"
            >
              <Text className="text-xs font-semibold tracking-wide text-accent">
                Actualizar
              </Text>
              <Feather name="arrow-right" size={11} color={ACCENT_COLOR} />
            </AnimatedPressable>
          ) : null}
        </AnimatedPressable>
      </View>
    </View>
  );
}
