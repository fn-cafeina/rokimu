import { useCallback, useRef, useState } from 'react';
import type { VideoPlayer } from 'expo-video';
import { usePlayerStore } from '@/stores/playerStore';
import { useHistoryStore } from '@/stores/historyStore';
import { useDownloadsStore } from '@/stores/downloadsStore';
import { downloadedForEpisode } from '@/utils/downloadQueue';
import { findHistoryEntry, makeHistoryEntry, addToHistorySafe } from '@/utils/history';
import { orderServers } from '@/utils/serverOrder';
import { useSettingsStore } from '@/stores/settingsStore';
import { toAppError } from '@/utils/errors';
import type { VideoServer } from '@/types';

/** A saved episode plays from disk, even offline: no servers, no stream. */
function playFromDisk(
  targetSlug: string,
  number: string,
  lastLanguage: string | null,
): boolean {
  const savedEntries = downloadedForEpisode(useDownloadsStore.getState().entries, targetSlug, number);
  const saved =
    savedEntries.find((entry) => entry.language === lastLanguage && entry.playlistUri != null) ??
    savedEntries.find((entry) => entry.playlistUri != null);
  if (saved?.playlistUri == null) return false;
  usePlayerStore.getState().playLocal(number, saved.playlistUri);
  return true;
}

function recordPreviousProgress(
  player: VideoPlayer,
  prevEpNumber: string,
  nextNumber: string,
  record: (number: string, progress?: number, duration?: number) => void,
): void {
  const ct = player.currentTime;
  const dur = player.duration;
  if (ct > 10 && dur > 0 && prevEpNumber !== '' && prevEpNumber !== nextNumber) {
    record(prevEpNumber, ct, dur);
  }
}

function settleAttemptFailure(attemptId: number, currentAttempt: number, error: unknown): void {
  if (attemptId !== currentAttempt) return;
  usePlayerStore.getState().failStream(toAppError(error));
}

function pickServer(servers: VideoServer[], lastLanguage: string | null): VideoServer | null {
  // The user's server and audio track are not negotiable: one server,
  // then the result is honest — success or error
  const ordered = orderServers(servers, useSettingsStore.getState().preferredServer);
  if (lastLanguage != null) {
    return ordered.find((s) => s.language === lastLanguage) ?? ordered[0] ?? null;
  }
  return ordered[0] ?? null;
}

export function useEpisodeNavigation(player: VideoPlayer, animeTitle: string, animeImage: string) {
  const lastLanguage = usePlayerStore((s) => s.lastLanguage);
  const addToHistory = useHistoryStore((s) => s.addToHistory);

  const [loading, setLoading] = useState(false);
  const [currentEpNumber, setCurrentEpNumber] = useState<string>('');
  const attemptRef = useRef(0);

  const resolveAndPlay = useCallback(
    async (targetSlug: string, targetEp: { number: string }) => {
      const attemptId = ++attemptRef.current;
      const prevEpNumber = currentEpNumber;
      const record = (number: string, progress?: number, duration?: number): void => {
        addToHistorySafe(addToHistory, makeHistoryEntry({
          title: animeTitle,
          url: targetSlug,
          image: animeImage,
          number,
          progress,
          duration,
        }));
      };

      recordPreviousProgress(player, prevEpNumber, targetEp.number, record);

      setLoading(true);
      player.pause();
      const store = usePlayerStore.getState();
      try {
        if (playFromDisk(targetSlug, targetEp.number, lastLanguage)) {
          setCurrentEpNumber(targetEp.number);
          const localExisting = findHistoryEntry(useHistoryStore.getState().lastViewed, targetSlug, targetEp.number);
          record(targetEp.number, localExisting?.progress, localExisting?.duration);
          return;
        }

        // Each store operation owns its own auth ladder; this only sequences
        // them and surfaces orchestrator failures into the stream resource
        const serversOutcome = await store.fetchServers(targetSlug, targetEp.number);
        if (serversOutcome.status === 'cancelled') return;
        if (serversOutcome.status === 'error') {
          store.failStream(serversOutcome.error);
          return;
        }

        const server = pickServer(serversOutcome.data, lastLanguage);
        if (server == null) {
          store.failStream({ type: 'UNKNOWN', message: 'No hay servidor disponible' });
          return;
        }

        const streamOutcome = await store.resolveStream(server, { slug: targetSlug, number: targetEp.number });
        if (streamOutcome.status !== 'success') return;

        const existing = findHistoryEntry(useHistoryStore.getState().lastViewed, targetSlug, targetEp.number);
        setCurrentEpNumber(targetEp.number);
        record(targetEp.number, existing?.progress, existing?.duration);
      } catch (error) {
        settleAttemptFailure(attemptId, attemptRef.current, error);
      } finally {
        // A superseded attempt must not clear the newer attempt's spinner
        if (attemptRef.current === attemptId) setLoading(false);
      }
    },
    [lastLanguage, player, addToHistory, animeTitle, animeImage, currentEpNumber],
  );

  return { resolveAndPlay, loading, currentEpNumber, setCurrentEpNumber };
}
