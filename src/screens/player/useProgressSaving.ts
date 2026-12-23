import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { VideoPlayer } from 'expo-video';
import { AppState } from 'react-native';
import { WATCHED_THRESHOLD } from '@/hooks/episodeProgress';
import { useHistoryStore } from '@/stores/historyStore';
import type { ResourceState } from '@/utils/resource';
import type { StreamUrlResult } from '@/types';

interface ProgressSavingInput {
  player: VideoPlayer;
  slug: string;
  title: string;
  image: string;
  currentEpNumber: string;
  streamUrl: string | null;
  streamStatus: ResourceState<StreamUrlResult>['status'];
  saveProgressRef: RefObject<() => void>;
}

export function useProgressSaving({
  player,
  slug,
  title,
  image,
  currentEpNumber,
  streamUrl,
  streamStatus,
  saveProgressRef,
}: ProgressSavingInput): void {
  const addToHistory = useHistoryStore((s) => s.addToHistory);

  const historyCtx = useRef({ title, url: slug, image, number: currentEpNumber });
  useEffect(() => {
    historyCtx.current = { title, url: slug, image, number: currentEpNumber };
  }, [title, slug, image, currentEpNumber]);

  const saveProgress = useCallback(() => {
    try {
      const ct = player.currentTime;
      const dur = player.duration;
      if (ct > 0 && dur > 0) {
        let progress = ct;
        if (dur > 0 && progress / dur >= WATCHED_THRESHOLD) progress = dur;
        void addToHistory({ ...historyCtx.current, progress, duration: dur, timestamp: Date.now() });
      }
    } catch {}
  }, [player, addToHistory]);
  useEffect(() => {
    saveProgressRef.current = saveProgress;
  }, [saveProgress, saveProgressRef]);

  useEffect(() => {
    // Sampling a payload that no longer owns the screen would save the previous
    // episode's position under the new episode's number
    if (streamUrl == null || streamStatus !== 'success') return;
    const interval = setInterval(saveProgress, 30000);
    return () => { clearInterval(interval); };
  }, [streamUrl, streamStatus, saveProgress]);

  useEffect(() => {
    const sub = player.addListener('playingChange', ({ isPlaying }) => {
      if (!isPlaying) saveProgress();
    });
    return () => { sub.remove(); };
  }, [player, saveProgress]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') saveProgress();
    });
    return () => { sub.remove(); };
  }, [saveProgress]);

  useEffect(() => {
    return () => {
      saveProgress();
    };
  }, [saveProgress]);
}
