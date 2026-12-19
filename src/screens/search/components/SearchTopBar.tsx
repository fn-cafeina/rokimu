import { AnimatedPressable } from "@/components/ui/AnimatedPressable";
import { ACCENT_COLOR, MUTED_ICON } from "@/config/theme";
import Feather from "@expo/vector-icons/Feather";
import { Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface SearchTopBarProps {
  searchTerm: string;
  onChangeText: (text: string) => void;
  onReset: () => void;
  hasQuery: boolean;
  summary: string | null;
  onOpenFilters: () => void;
  onClearFilters: () => void;
}

export function SearchTopBar({
  searchTerm,
  onChangeText,
  onReset,
  hasQuery,
  summary,
  onOpenFilters,
  onClearFilters,
}: SearchTopBarProps) {
  const insets = useSafeAreaInsets();
  const filtered = summary != null;

  return (
    <View className="px-5 pb-4" style={{ paddingTop: insets.top + 16 }}>
      <View className="flex-row items-center h-12 bg-neutral-900 rounded-xl border border-neutral-800 px-4">
        <Feather name="search" size={18} color={MUTED_ICON} style={{ marginRight: 8 }} />
        <TextInput
          className="flex-1 text-white text-base font-normal h-12"
          placeholder="Buscar anime..."
          placeholderTextColor={MUTED_ICON}
          value={searchTerm}
          onChangeText={onChangeText}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
        />
        {searchTerm.length > 0 ? (
          <Feather name="x" size={16} color={MUTED_ICON} onPress={onReset} style={{ padding: 8 }} />
        ) : null}
      </View>

      {/* The site's search endpoint takes no filters, so the sheet stays out of
          the way while a query is typed */}
      {!hasQuery ? (
        <View className="flex-row items-center mt-3">
          <AnimatedPressable
            onPress={onOpenFilters}
            accessibilityLabel="Filtrar el catálogo"
            className={`flex-row items-center rounded-full border px-3 py-1.5 ${filtered ? "bg-neutral-800 border-neutral-600" : "bg-neutral-900 border-neutral-800"}`}
          >
            <Feather name="sliders" size={12} color={filtered ? ACCENT_COLOR : MUTED_ICON} />
            <Text className={`text-xs ml-2 ${filtered ? "text-white" : "text-neutral-400"}`}>
              {summary ?? "Filtros"}
            </Text>
          </AnimatedPressable>
          {filtered ? (
            <Feather name="x" size={14} color={MUTED_ICON} onPress={onClearFilters} style={{ padding: 8 }} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
