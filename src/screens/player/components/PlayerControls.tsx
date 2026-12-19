import { ACCENT_COLOR } from "@/config/theme";
import { NEXT_EPISODE_COUNTDOWN_SECONDS } from "@/config/player";
import { AnimatedPressable } from "@/components/ui/AnimatedPressable";
import { useAutoHide } from "@/hooks/useAutoHide";
import Feather from "@expo/vector-icons/Feather";
import Slider from "@react-native-community/slider";
import type { SkipInterval, SkipTimes } from "@/types";
import type { VideoPlayer } from "expo-video";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Animated, Pressable, Text, View } from "react-native";

interface PlayerControlsProps {
  player: VideoPlayer;
  animeTitle: string;
  episodeNumber: string;
  /** Opening/ending intervals for the episode on screen; null when unknown */
  skipTimes: SkipTimes | null;
  hasPrev: boolean;
  hasNext: boolean;
  loading: boolean;
  insetTop: number;
  nextEpisodeCountdown: number | null;
  nextEpisodeNumber: string | null;
  onPrev: () => void;
  onNext: () => void;
  onBack: () => void;
  onCancelNextEpisode: () => void;
  onConfirmNextEpisode: () => void;
}

function formatTime(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return "0:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function PlayerControls({
  player, animeTitle, episodeNumber, skipTimes,
  hasPrev, hasNext, loading, insetTop, nextEpisodeCountdown, nextEpisodeNumber,
  onPrev, onNext, onBack, onCancelNextEpisode, onConfirmNextEpisode,
}: PlayerControlsProps) {
  // Playback time lives here: the player screen no longer re-renders twice a
  // second just to pass currentTime and duration down
  const [playState, setPlayState] = useState({
    currentTime: 0,
    duration: player.duration,
    isPlaying: player.playing,
  });
  const { currentTime, duration, isPlaying } = playState;
  useEffect(() => {
    const timeSub = player.addListener("timeUpdate", ({ currentTime: time }) => {
      setPlayState((prev) => ({ ...prev, currentTime: time, duration: player.duration }));
    });
    const playingSub = player.addListener("playingChange", ({ isPlaying: playing }) => {
      setPlayState((prev) => ({ ...prev, isPlaying: playing }));
    });
    return () => {
      timeSub.remove();
      playingSub.remove();
    };
  }, [player]);

  const [visible, setVisible] = useState(true);
  const [slidingValue, setSlidingValue] = useState<number | null>(null);
  const [pendingSeek, setPendingSeek] = useState<number | null>(null);
  const { restartTimer, clearTimer } = useAutoHide(visible, isPlaying, 3000, () => { setVisible(false); });

  const [fadeAnim] = useState(() => new Animated.Value(1));

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: visible ? 1 : 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [visible, fadeAnim]);

  const displayTime = slidingValue ?? pendingSeek ?? currentTime;
  const isSliding = slidingValue != null;

  // The active interval becomes a skip button a few seconds before its start;
  // an interval longer than the episode belongs to another cut and is dropped.
  // A used interval is recorded and never offered again for the episode: after
  // the seek the 0.5s time update would otherwise leave the button up for one
  // more tick, inviting a second tap back to the same point.
  const [skipped, setSkipped] = useState<{ key: string; ends: number[] }>({ key: "", ends: [] });
  const skipKey = skipTimes != null ? `${skipTimes.op?.start ?? -1}_${skipTimes.ed?.start ?? -1}` : "";
  const skippedEnds = useMemo(() => (skipped.key === skipKey ? skipped.ends : []), [skipped, skipKey]);
  const activeSkip = useMemo(() => {
    if (skipTimes == null) return null;
    const inWindow = (interval: SkipInterval, label: string): { label: string; end: number } | null => {
      if (skippedEnds.includes(interval.end)) return null;
      if (duration > 0 && interval.end > duration * 1.05) return null;
      if (currentTime < interval.start - 5 || currentTime >= interval.end) return null;
      return { label, end: interval.end };
    };
    return (skipTimes.op != null ? inWindow(skipTimes.op, "Saltar opening") : null)
      ?? (skipTimes.ed != null ? inWindow(skipTimes.ed, "Saltar ending") : null);
  }, [skipTimes, currentTime, duration, skippedEnds]);

  // Render-phase latch: once playback catches up to a pending seek, hand
  // control back to playback instead of pinning the slider.
  if (pendingSeek != null && Math.abs(currentTime - pendingSeek) < 1) {
    setPendingSeek(null);
  }

  const toggle = useCallback(() => {
    if (nextEpisodeCountdown !== null) return;
    setVisible((v) => !v);
    clearTimer();
  }, [clearTimer, nextEpisodeCountdown]);

  const seekBack = useCallback(() => {
    if (loading) return;
    // seekBy lets the player snap to a nearby keyframe instead of an exact frame
    player.seekBy(-10);
    restartTimer();
  }, [player, loading, restartTimer]);

  const seekForward = useCallback(() => {
    if (loading) return;
    player.seekBy(10);
    restartTimer();
  }, [player, loading, restartTimer]);

  const togglePlay = useCallback(() => {
    if (loading) return;
    if (player.playing) { player.pause(); } else { player.play(); }
    restartTimer();
  }, [player, loading, restartTimer]);

  const skipNow = useCallback(() => {
    if (activeSkip == null) return;
    // eslint-disable-next-line react-hooks/immutability -- expo-video player is a native imperative handle; seeking mutates it by design
    player.currentTime = activeSkip.end;
    setSkipped({ key: skipKey, ends: [...skippedEnds, activeSkip.end] });
    restartTimer();
  }, [activeSkip, player, restartTimer, skipKey, skippedEnds]);

  const btn = "rounded-full justify-center items-center bg-white/10";
  const btnBig = "w-16 h-16";
  const showCountdown = nextEpisodeCountdown !== null;

  return (
    <View className="absolute inset-0" style={{ elevation: 10 }}>
      <Pressable className="absolute inset-0" onPress={toggle} />

      {!showCountdown ? (
        <>
          {activeSkip != null && (
            <AnimatedPressable
              onPress={skipNow}
              className="absolute flex-row items-center gap-1.5 rounded-lg border border-neutral-700/80 px-3.5 py-2"
              style={{ right: 16, top: insetTop + 6, zIndex: 6, backgroundColor: "rgba(23,23,23,0.85)" }}
            >
              <Feather name="skip-forward" size={13} color={ACCENT_COLOR} />
              <Text className="text-sm font-medium" style={{ color: ACCENT_COLOR }}>{activeSkip.label}</Text>
            </AnimatedPressable>
          )}

          <Animated.View
            className="absolute inset-0"
            pointerEvents={visible ? "box-none" : "none"}
            style={{ opacity: fadeAnim }}
          >
            <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.6)", zIndex: 1, elevation: 1 }} pointerEvents="none" />

            <View
              className="absolute inset-0"
              pointerEvents="box-none"
              style={{ zIndex: 2 }}
            >
              <View className="flex-1">
                <View className="absolute top-0 left-0 right-0 flex-row items-start px-4" style={{ paddingTop: insetTop + 8, zIndex: 10 }}>
                  <AnimatedPressable onPress={onBack} hitSlop={8} style={{ paddingTop: 2 }}>
                    <Feather name="chevron-left" size={24} color="white" />
                  </AnimatedPressable>
                  <View className="ml-3 flex-1">
                    <Text className="text-white font-semibold text-sm" numberOfLines={1}>{animeTitle}</Text>
                    <Text className="text-neutral-400 text-xs">Episodio {episodeNumber}</Text>
                  </View>
                </View>

                <View className="flex-1 justify-center items-center">
                  <View className="flex-row items-center justify-center gap-6 px-8">
                    <AnimatedPressable onPress={onPrev} disabled={!hasPrev || loading} className={`${btn} w-12 h-12`}>
                      <Feather name="skip-back" size={22} color="white" style={(!hasPrev || loading) ? { opacity: 0.4 } : undefined} />
                    </AnimatedPressable>

                    <AnimatedPressable onPress={seekBack} disabled={loading} debounceMs={0} className={`${btn} w-12 h-12`}>
                      <Feather name="rotate-ccw" size={22} color="white" style={loading ? { opacity: 0.4 } : undefined} />
                    </AnimatedPressable>

                    <AnimatedPressable onPress={togglePlay} disabled={loading} className={`${btn} ${btnBig}`}>
                      {loading ? (
                        <ActivityIndicator size="small" color="white" />
                      ) : (
                        <Feather
                          name={isPlaying ? "pause" : "play"}
                          size={28}
                          color="white"
                          style={{ paddingLeft: isPlaying ? 0 : 2 }}
                        />
                      )}
                    </AnimatedPressable>

                    <AnimatedPressable onPress={seekForward} disabled={loading} debounceMs={0} className={`${btn} w-12 h-12`}>
                      <Feather name="rotate-cw" size={22} color="white" style={loading ? { opacity: 0.4 } : undefined} />
                    </AnimatedPressable>

                    <AnimatedPressable onPress={onNext} disabled={!hasNext || loading} className={`${btn} w-12 h-12`}>
                      <Feather name="skip-forward" size={22} color="white" style={(!hasNext || loading) ? { opacity: 0.4 } : undefined} />
                    </AnimatedPressable>
                  </View>
                </View>
              </View>
            </View>
          </Animated.View>

          <Animated.View
            className="absolute bottom-0 left-0 right-0"
            style={{ opacity: fadeAnim, zIndex: 3 }}
            pointerEvents={visible ? "box-none" : "none"}
          >
            <View className="px-4 pb-6 pt-3">
              <View className="flex-row items-center gap-2">
                <Text className={`text-xs text-right ${isSliding ? "text-accent" : "text-white"}`}>
                  {formatTime(displayTime)}
                </Text>

                <View className="flex-1">
                  <Slider
                    style={{ width: "100%", height: 20, opacity: duration > 0 ? 1 : 0 }}
                    minimumValue={0}
                    maximumValue={duration > 0 ? duration : 1}
                    value={displayTime}
                    onValueChange={(v) => {
                      clearTimer();
                      setSlidingValue(v);
                    }}
                    onSlidingStart={() => {
                      clearTimer();
                      setSlidingValue(player.currentTime);
                      // Boosts codec rate and avoids decoder flush while dragging
                      // eslint-disable-next-line react-hooks/immutability -- scrubbing flags live on the imperative player handle
                      player.scrubbingModeOptions = { scrubbingModeEnabled: true };
                    }}
                    onSlidingComplete={(v) => {
                      // Must run even if loading: leaving scrubbing enabled
                      // suppresses playback on Android indefinitely
                      // eslint-disable-next-line react-hooks/immutability -- scrubbing flags live on the imperative player handle
                      player.scrubbingModeOptions = { scrubbingModeEnabled: false };
                      if (loading) return;
                      player.currentTime = v;
                      setPendingSeek(v);
                      setSlidingValue(null);
                      restartTimer();
                    }}
                    minimumTrackTintColor={ACCENT_COLOR}
                    maximumTrackTintColor="rgba(255,255,255,0.25)"
                    thumbTintColor={ACCENT_COLOR}
                  />
                </View>

                <Text className="text-white text-xs">
                  {formatTime(duration)}
                </Text>
              </View>
            </View>
          </Animated.View>
        </>
      ) : null}

      {showCountdown ? (
        <View className="absolute inset-0" style={{ zIndex: 20, elevation: 20, backgroundColor: "rgba(0,0,0,0.85)" }}>
          <View className="flex-1 items-center justify-center">
            <View className="w-72 bg-neutral-900 rounded-lg border border-neutral-800 overflow-hidden">
              <View className="px-5 pt-5 pb-4 items-center gap-3">
                <Text className="text-[11px] font-medium text-neutral-400 uppercase tracking-widest">
                  Siguiente episodio
                </Text>
                {nextEpisodeNumber != null && (
                  <Text className="text-neutral-200 text-base font-semibold">
                    Episodio {nextEpisodeNumber}
                  </Text>
                )}
                <View className="w-full h-1 bg-neutral-800 rounded-full overflow-hidden">
                  <View
                    className="h-full bg-accent rounded-full"
                    style={{ width: `${((nextEpisodeCountdown ?? 0) / NEXT_EPISODE_COUNTDOWN_SECONDS) * 100}%` }}
                  />
                </View>
              </View>
              <View className="flex-row border-t border-neutral-800">
                <AnimatedPressable
                  onPress={onCancelNextEpisode}
                  className="flex-1 py-3 items-center"
                  hitSlop={8}
                >
                  <Text className="text-sm text-neutral-300">Cancelar</Text>
                </AnimatedPressable>
                <View className="w-px bg-neutral-800" />
                <AnimatedPressable
                  onPress={onConfirmNextEpisode}
                  className="flex-1 py-3 items-center"
                  hitSlop={8}
                >
                  <Text className="text-sm text-accent font-medium">Saltar ahora</Text>
                </AnimatedPressable>
              </View>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
