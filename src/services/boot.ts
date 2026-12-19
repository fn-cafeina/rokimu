import { useDownloadsStore, DOWNLOADS_KEY, DOWNLOAD_CONCURRENCY_KEY, DEFAULT_DOWNLOAD_CONCURRENCY, type DownloadEntry } from "@/stores/downloadsStore";
import { useHistoryStore, HISTORY_KEY } from "@/stores/historyStore";
import { useSavedStore, SAVED_KEY } from "@/stores/savedStore";
import { useSettingsStore, EPISODE_ORDER_KEY, EPISODE_ORDER_BY_SLUG_KEY, PREFERRED_SERVER_KEY } from "@/stores/settingsStore";
import { useUpdateStore, UPDATE_CHECK_KEY } from "@/stores/updateStore";
import { isWorthKeepingOffline } from "@/hooks/useAnimeSnapshot";
import { prunePersistedRanges } from "@/hooks/usePersistedRange";
import { resetToPortrait } from "@/services/playerUI";
import { scanDownloadFolders } from "@/services/downloadPaths";
import { pruneAnimeSnapshots } from "@/utils/animeSnapshot";
import { purgeSourceCache, pruneExpiredCache } from "@/utils/cache";
import { logger } from "@/utils/logger";
import { storage } from "@/utils/storage";
import type { Anime, HistoryItem } from "@/types";

const UPDATE_CHECK_ATTEMPTS = 3;
const UPDATE_CHECK_RETRY_DELAY = 2000;
// The sweep parses every cached entry just to read its expiration (up to the
// 6MB AsyncStorage cap), so it runs after first paint instead of competing
// with it
const CACHE_SWEEP_DELAY_MS = 10_000;

function runUpdateCheckWithRetry(attempt = 1): void {
  void useUpdateStore.getState().checkForUpdates().then((ok) => {
    const { updateCheckEnabled } = useUpdateStore.getState();
    if (!ok && updateCheckEnabled !== false && attempt < UPDATE_CHECK_ATTEMPTS) {
      setTimeout(() => runUpdateCheckWithRetry(attempt + 1), UPDATE_CHECK_RETRY_DELAY * attempt);
    }
  });
}

const BOOT_KEYS = [
  HISTORY_KEY,
  SAVED_KEY,
  EPISODE_ORDER_KEY,
  EPISODE_ORDER_BY_SLUG_KEY,
  PREFERRED_SERVER_KEY,
  UPDATE_CHECK_KEY,
  DOWNLOADS_KEY,
  DOWNLOAD_CONCURRENCY_KEY,
] as const;

/**
 * Hydrates every persisted store, then runs the housekeeping sweeps.
 * The root layout only waits on this promise before rendering the routes.
 */
export async function bootApp(): Promise<void> {
  // One batch: the slowest read bounds boot. None of these touch the store
  // keys, so the orientation reset and the cache purge ride the same wave.
  const [values, folders] = await Promise.all([
    Promise.all([
      resetToPortrait(),
      purgeSourceCache(),
      storage.getMany(BOOT_KEYS),
    ]).then(([, , read]) => read),
    scanDownloadFolders(),
  ]);
  // Fire and forget, and late: nothing waits on it (see CACHE_SWEEP_DELAY_MS)
  setTimeout(() => void pruneExpiredCache(), CACHE_SWEEP_DELAY_MS);
  useHistoryStore.getState().initialize((values[HISTORY_KEY] as HistoryItem[] | undefined) ?? []);
  useSavedStore.getState().initialize((values[SAVED_KEY] as Anime[] | undefined) ?? []);
  useSettingsStore.getState().initialize(
    (values[EPISODE_ORDER_KEY] as "asc" | "desc" | undefined) ?? "asc",
    (values[PREFERRED_SERVER_KEY] as "HLS" | "Byse" | null | undefined) ?? null,
    (values[EPISODE_ORDER_BY_SLUG_KEY] as Record<string, "asc" | "desc"> | undefined) ?? {},
  );
  const updateCheckEnabled = values[UPDATE_CHECK_KEY] as boolean | undefined;
  useUpdateStore.getState().initialize(updateCheckEnabled !== false);
  useDownloadsStore.getState().initialize(
    (values[DOWNLOADS_KEY] as DownloadEntry[] | undefined) ?? [],
    (values[DOWNLOAD_CONCURRENCY_KEY] as number | undefined) ?? DEFAULT_DOWNLOAD_CONCURRENCY,
    folders,
  );
  // Stored detail and episode ranges outlive the cache, so the sweep waits
  // for the lists that decide what is still worth keeping offline
  void pruneAnimeSnapshots(isWorthKeepingOffline);
  void prunePersistedRanges(isWorthKeepingOffline);
  logger.info("lifecycle", "App boot complete");

  if (updateCheckEnabled !== false) {
    runUpdateCheckWithRetry();
  }
}
