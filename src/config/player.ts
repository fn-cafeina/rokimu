/** Countdown shown before the player jumps to the next episode. */
export const NEXT_EPISODE_COUNTDOWN_SECONDS = 10;

/** HLS seeks snap to segment keyframes: a few seconds of slack keeps them cheap. */
export const SEEK_TOLERANCE_SECONDS = 3;
export const SEEK_STEP_SECONDS = 10;
export const SEEK_DEBOUNCE_MS = 120;
export const SEEK_CONFIRM_SLACK_SECONDS = SEEK_TOLERANCE_SECONDS + 0.5;
