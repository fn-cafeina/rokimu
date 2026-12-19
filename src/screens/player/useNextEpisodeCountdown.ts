import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { NEXT_EPISODE_COUNTDOWN_SECONDS } from '@/config/player';
import type { Episode } from '@/types';

interface CountdownInput {
  nextEpisode: Episode | null;
  slug: string;
  currentEpNumber: string;
  resolveAndPlay: (slug: string, episode: { number: string }) => Promise<void>;
  saveProgressRef: RefObject<() => void>;
}

export function useNextEpisodeCountdown({
  nextEpisode,
  slug,
  currentEpNumber,
  resolveAndPlay,
  saveProgressRef,
}: CountdownInput) {
  const [nextEpisodeCountdown, setNextEpisodeCountdown] = useState<number | null>(null);
  const [countdownEp, setCountdownEp] = useState<string | null>(null);
  const nextEpisodeTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const nextEpisodeCountdownRef = useRef<number | null>(null);

  const clearNextEpisodeTimer = useCallback(() => {
    if (nextEpisodeTimer.current) {
      clearInterval(nextEpisodeTimer.current);
      nextEpisodeTimer.current = undefined;
    }
    nextEpisodeCountdownRef.current = null;
    setNextEpisodeCountdown(null);
  }, []);

  const confirmNextEpisode = useCallback(() => {
    clearNextEpisodeTimer();
    if (nextEpisode) {
      saveProgressRef.current();
      void resolveAndPlay(slug, nextEpisode);
    }
  }, [clearNextEpisodeTimer, nextEpisode, slug, resolveAndPlay, saveProgressRef]);

  const cancelNextEpisode = useCallback(() => {
    clearNextEpisodeTimer();
  }, [clearNextEpisodeTimer]);

  const startNextEpisodeCountdown = useCallback(() => {
    if (!nextEpisode) return;
    nextEpisodeCountdownRef.current = NEXT_EPISODE_COUNTDOWN_SECONDS;
    setNextEpisodeCountdown(NEXT_EPISODE_COUNTDOWN_SECONDS);
    setCountdownEp(currentEpNumber);
    nextEpisodeTimer.current = setInterval(() => {
      const prev = nextEpisodeCountdownRef.current;
      if (prev === null || prev <= 0) {
        clearNextEpisodeTimer();
        saveProgressRef.current();
        void resolveAndPlay(slug, nextEpisode);
        return;
      }
      nextEpisodeCountdownRef.current = prev - 1;
      setNextEpisodeCountdown(prev - 1);
    }, 1000);
  }, [nextEpisode, clearNextEpisodeTimer, slug, resolveAndPlay, currentEpNumber, saveProgressRef]);

  // Leaving the screen mid-countdown: without this the interval survives the
  // unmount and auto-advances ten seconds later on a disposed player
  useEffect(() => clearNextEpisodeTimer, [clearNextEpisodeTimer]);

  // Episode changed: kill any pending auto-next timer. The countdown state is
  // gated on countdownEp when passed to the controls, so no setState here.
  useEffect(() => {
    if (nextEpisodeTimer.current) {
      clearInterval(nextEpisodeTimer.current);
      nextEpisodeTimer.current = undefined;
    }
    nextEpisodeCountdownRef.current = null;
  }, [currentEpNumber]);

  return {
    nextEpisodeCountdown: countdownEp === currentEpNumber ? nextEpisodeCountdown : null,
    startNextEpisodeCountdown,
    confirmNextEpisode,
    cancelNextEpisode,
  };
}
