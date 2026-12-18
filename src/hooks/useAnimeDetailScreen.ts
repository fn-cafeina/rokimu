import { useCallback, useMemo, useState } from "react";
import type { AppError, Episode, VideoServer } from "@/types";
import { usePlayerStore } from "@/stores/playerStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useHistoryStore } from "@/stores/historyStore";
import { useAnimeDetail } from "./useAnimeDetail";
import { usePersistedRange } from "./usePersistedRange";
import { computeEpisodePagination } from "./episodePagination";
import { errorFor, isLoadingFor } from "@/utils/resource";
import { findHistoryEntry, makeHistoryEntry, addToHistorySafe } from "@/utils/history";
import { navigateToPlayer } from "@/utils/navigation";
import type { DownloadEntry } from "@/stores/downloadsStore";
import { useNetworkStatus } from "./useNetworkStatus";

export function useAnimeDetailScreen(slug: string) {
  const { anime, view, isLoading: isAnimeLoading, isRefreshing, error, hasLoaded, refresh } = useAnimeDetail(slug);
  const resolveStream = usePlayerStore((s) => s.resolveStream);
  const serversResource = usePlayerStore((s) => s.servers);
  const fetchServers = usePlayerStore((s) => s.fetchServers);
  // Each series keeps its own order: flipping one never reorders the rest
  const episodeOrder = useSettingsStore((s) => s.episodeOrderBySlug[slug] ?? s.episodeOrder);
  const setEpisodeOrder = useSettingsStore((s) => s.setEpisodeOrder);
  const addToHistory = useHistoryStore((s) => s.addToHistory);
  const [selectedEpisode, setSelectedEpisode] = useState<Episode | null>(null);
  const { isInternetReachable } = useNetworkStatus();
  const [isExpanded, setIsExpanded] = useState(false);

  const [activeRangeIdx, setActiveRangeIdx, isRestoring] = usePersistedRange(slug);
  const { ranges, visibleEpisodes } = useMemo(
    () => computeEpisodePagination(anime?.episodes, episodeOrder, activeRangeIdx),
    [anime?.episodes, episodeOrder, activeRangeIdx],
  );
  // A remembered index outlives a list that shrank under it: highlight the
  // range the episodes on screen actually belong to
  const rangeIdx = ranges[activeRangeIdx] != null ? activeRangeIdx : 0;

  // Servers belong to one episode: key them the same way so the modal can
  // never show another episode's list or a stale error
  const serversKey = selectedEpisode != null ? `${slug}_${selectedEpisode.number}` : null;
  const servers = useMemo<VideoServer[]>(
    () => (serversKey != null && serversResource.dataKey === serversKey ? serversResource.data ?? [] : []),
    [serversKey, serversResource.dataKey, serversResource.data],
  );
  const serverLoading = serversKey != null && isLoadingFor(serversResource, serversKey);
  const serverError: AppError | null = serversKey != null ? errorFor(serversResource, serversKey) : null;

  const openPlayer = useCallback(
    (episode: Episode) => {
      if (!anime) return;
      const existing = findHistoryEntry(useHistoryStore.getState().lastViewed, slug, episode.number);
      addToHistorySafe(addToHistory, makeHistoryEntry({
        title: anime.title,
        image: anime.image,
        url: slug,
        number: episode.number,
        progress: existing?.progress,
        duration: existing?.duration,
      }));
      navigateToPlayer({
        slug,
        number: episode.number,
        title: anime.title,
        image: anime.image,
      });
    },
    [anime, slug, addToHistory],
  );

  const playSaved = useCallback(
    (episode: Episode, entry: DownloadEntry) => {
      if (entry.playlistUri == null) return;
      // The player reads the stream from the store on mount; a local episode
      // must settle it here, exactly like a server pick does
      usePlayerStore.getState().playLocal(episode.number, entry.playlistUri);
      openPlayer(episode);
    },
    [openPlayer],
  );

  // The sheet is the only place a saved episode is played or deleted, so it
  // opens the same way whether the copy exists already or not
  const openSheet = useCallback(
    (ep: Episode) => {
      setSelectedEpisode(ep);
      if (isInternetReachable === false) return;
      // The runner aborts the previous load on every call: refetching an
      // episode that is already loading keeps its server rows empty until a
      // fetch survives a whole close/open cycle
      if (!isLoadingFor(usePlayerStore.getState().servers, `${slug}_${ep.number}`)) {
        void fetchServers(slug, ep.number);
      }
    },
    [slug, fetchServers, isInternetReachable],
  );

  const handleEpisodePress = openSheet;
  const handleDownloadPress = openSheet;

  const playServer = useCallback(
    (server: VideoServer, ep: Episode) => {
      void resolveStream(server, { slug, number: ep.number });
      openPlayer(ep);
    },
    [resolveStream, slug, openPlayer],
  );

  const retryServers = useCallback(() => {
    if (selectedEpisode != null) void fetchServers(slug, selectedEpisode.number, true);
  }, [slug, selectedEpisode, fetchServers]);

  const toggleEpisodeOrder = useCallback(() => {
    void setEpisodeOrder(slug, episodeOrder === "asc" ? "desc" : "asc");
  }, [setEpisodeOrder, slug, episodeOrder]);

  const closeModal = useCallback(() => setSelectedEpisode(null), []);

  return {
    anime,
    view,
    isAnimeLoading,
    isRefreshing,
    error,
    hasLoaded,
    refresh,
    playSaved,
    playServer,
    servers,
    serverLoading,
    serverError,
    serverOffline: isInternetReachable === false,
    retryServers,
    episodeOrder,
    toggleEpisodeOrder,
    isAscending: episodeOrder === "asc",
    activeRangeIdx: rangeIdx,
    setActiveRangeIdx,
    isRestoring,
    ranges,
    visibleEpisodes,
    handleEpisodePress,
    handleDownloadPress,
    selectedEpisode,
    setSelectedEpisode,
    isExpanded,
    setIsExpanded,
    selectEpisode: setSelectedEpisode,
    closeModal,
  };
}
