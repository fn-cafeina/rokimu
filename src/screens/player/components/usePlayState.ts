import type { VideoPlayer } from 'expo-video';
import { useEffect, useState } from 'react';

/** Playback time lives here: the player screen no longer re-renders twice a
 * second just to pass currentTime and duration down. */
export function usePlayState(player: VideoPlayer) {
  const [playState, setPlayState] = useState({
    currentTime: 0,
    duration: player.duration,
    isPlaying: player.playing,
    isBuffering: player.status === 'loading',
  });

  useEffect(() => {
    const timeSub = player.addListener('timeUpdate', ({ currentTime: time }) => {
      setPlayState((prev) => ({ ...prev, currentTime: time, duration: player.duration }));
    });
    const playingSub = player.addListener('playingChange', ({ isPlaying: playing }) => {
      setPlayState((prev) => ({ ...prev, isPlaying: playing }));
    });
    const statusSub = player.addListener('statusChange', ({ status }) => {
      setPlayState((prev) => ({ ...prev, isBuffering: status === 'loading' }));
    });
    return () => {
      timeSub.remove();
      playingSub.remove();
      statusSub.remove();
    };
  }, [player]);

  return playState;
}
