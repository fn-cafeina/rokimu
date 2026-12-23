/** Countdown shown before the player jumps to the next episode. */
export const NEXT_EPISODE_COUNTDOWN_SECONDS = 10;

/** HLS seeks snap to segment keyframes: a few seconds of slack keeps them cheap. */
export const SEEK_TOLERANCE_SECONDS = 3;
export const SEEK_STEP_SECONDS = 10;
export const SEEK_DEBOUNCE_MS = 120;
export const SEEK_CONFIRM_SLACK_SECONDS = SEEK_TOLERANCE_SECONDS + 0.5;

/** 90s with no byte cap grew memory on high-bitrate streams. */
export const FORWARD_BUFFER_SECONDS = 30;
export const MAX_BUFFER_BYTES = 50 * 1024 * 1024;
