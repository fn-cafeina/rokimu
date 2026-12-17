/**
 * The decisions the request loop makes per attempt, kept apart from the loop
 * itself. Pure: the self-check runs them without a network or a device.
 */

export type FailurePlan =
  /** The origin refused the request: the ladder retries it once */
  | "auth"
  /** Worth the same request again: 5xx and 429 answer differently */
  | "retry"
  /** Nothing left to try: the caller reads the response */
  | "final";

/**
 * What to do with a non-ok response. A refusal (401/403) here is a block or a
 * hiccups of the origin, not a session to refresh, so the ladder decides; a
 * 5xx or 429 is worth the same request again while attempts remain.
 */
export function failurePlan(input: { status: number; hasMoreAttempts: boolean }): FailurePlan {
  const { status, hasMoreAttempts } = input;
  if (status === 401 || status === 403) return "auth";
  if ((status >= 500 || status === 429) && hasMoreAttempts) return "retry";
  return "final";
}

/** A timeout says the host is silent: only so many of those are worth waiting. */
export function timeoutPlan(attempt: number, timeoutAttempts: number): "retry" | "final" {
  return attempt + 1 < timeoutAttempts ? "retry" : "final";
}
