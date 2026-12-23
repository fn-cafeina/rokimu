import type { VideoPlayer } from 'expo-video';
import { useEffect, useRef, useState } from 'react';

/** Playback time lives here: the player screen no longer re-renders twice a
 * second just to pass currentTime and duration down. */
export function usePlayState(player: VideoPlayer) {
  const [playState, setPlayState] = useState({
    currentTime: 0,
    duration: player.duration,
    isPlaying: player.playing,
    isBuffering: player.status === 'loading',
  });

  const clearBufferingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const timeSub = player.addListener('timeUpdate', ({ currentTime: time }) => {
      setPlayState((prev) => ({ ...prev, currentTime: time, duration: player.duration }));
    });
    const playingSub = player.addListener('playingChange', ({ isPlaying: playing }) => {
      setPlayState((prev) => ({ ...prev, isPlaying: playing }));
    });
    const statusSub = player.addListener('statusChange', ({ status }) => {
      if (status === 'loading') {
        if (clearBufferingTimer.current) {
          clearTimeout(clearBufferingTimer.current);
          clearBufferingTimer.current = undefined;
        }
        setPlayState((prev) => (prev.isBuffering ? prev : { ...prev, isBuffering: true }));
        return;
      }
      // Ready and buffering alternate during a seek: hold the spinner briefly
      // so the controls do not flash play/pause icons in between
      if (clearBufferingTimer.current) return;
      clearBufferingTimer.current = setTimeout(() => {
        clearBufferingTimer.current = undefined;
        setPlayState((prev) => ({ ...prev, isBuffering: false }));
      }, 300);
    });
    return () => {
      if (clearBufferingTimer.current) clearTimeout(clearBufferingTimer.current);
      timeSub.remove();
      playingSub.remove();
      statusSub.remove();
    };
  }, [player]);

  return playState;
}
