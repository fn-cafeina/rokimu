import { logger } from "./logger";
import { isAuthError, toAppError } from "./errors";
import { TIMEOUTS } from "@/config/cache";

// Full-jitter exponential backoff (AWS-style): random within [floor, min(max, base * 2^attempt))
// Floor keeps ladder retries off a closed gate on slow networks instead of hammering it instantly
export function backoffDelay(attempt: number): number {
  const cap = Math.min(TIMEOUTS.RETRY_MAX_DELAY, TIMEOUTS.RETRY_BASE_DELAY * 2 ** attempt);
  const floor = Math.min(cap, 500);
  return floor + Math.floor(Math.random() * (cap - floor + 1));
}

interface WithAuthRetryOptions {
  /** Optional caller signal for cooperative abort between attempts */
  signal?: AbortSignal;
  /** Extra predicate when the caller carries its own superseded-state (e.g. local AbortController) */
  isAborted?: () => boolean;
  /** Retries after the first attempt; 0 disables retry */
  maxRetries?: number;
  /** Tag for logs; errors propagate to the caller regardless */
  tag: string;
}

/**
 * Single ladder for every store. A refusal (AUTH_ERROR) is retried after a
 * backoff while attempts remain; any other error propagates immediately.
 * Abort checks stay with the caller.
 */
export async function withAuthRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: WithAuthRetryOptions,
): Promise<T> {
  const { signal, isAborted, maxRetries = 1, tag } = options;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted || isAborted?.()) {
      logger.debug(tag, "Aborted before attempt, stopping ladder");
      const abort = new Error("aborted");
      abort.name = "AbortError";
      throw abort;
    }
    const startedAt = Date.now();
    try {
      const result = await operation(attempt);
      if (attempt > 0) logger.info(tag, `Retry ${attempt} succeeded`);
      return result;
    } catch (error) {
      lastError = error;
      const elapsedMs = Date.now() - startedAt;
      if (!isAuthError(error) || attempt >= maxRetries) {
        logger.warn(tag, `Settled ${toAppError(error).type} in ${elapsedMs}ms (attempt ${attempt})`, error);
        throw error;
      }
      logger.info(tag, `Origin refused, retrying (${attempt + 1}/${maxRetries})...`);
      await new Promise((resolve) => setTimeout(resolve, backoffDelay(attempt)));
    }
  }
  throw lastError;
}
