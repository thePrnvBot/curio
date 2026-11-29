/**
 * Per-user sliding-window rate limiter for mutating tRPC procedures.
 *
 * Personal-app scale: one process, one database, so an in-memory window per
 * (procedure, user) key is honest accounting. The window is a list of
 * timestamps — the Nth request inside `windowMs` is denied until the oldest
 * timestamp ages out, which is a true sliding window, not fixed buckets that
 * let a burst through at each bucket boundary. For a multi-instance
 * deployment swap the map for a shared store.
 */

export interface SlidingWindowRateLimitOptions {
  /** Requests allowed inside the window. */
  readonly limit: number;
  /** Window size in milliseconds. */
  readonly windowMs: number;
  /** Injectable clock so tests never wait on real time. */
  readonly now?: () => number;
}

export interface SlidingWindowRateLimitDecision {
  readonly allowed: boolean;
  /** Allowances left after this check; 0 when denied. */
  readonly remaining: number;
  /** Whole seconds until the oldest hit ages out; 0 when allowed. */
  readonly retryAfterSeconds: number;
}

export type SlidingWindowRateLimiter = (
  key: string
) => SlidingWindowRateLimitDecision;

/** Housekeeping cadence: how often fully-expired keys are dropped. */
const PRUNE_INTERVAL_MS = 60_000;

export function createSlidingWindowLimiter(
  options: SlidingWindowRateLimitOptions
): SlidingWindowRateLimiter {
  const { limit, windowMs } = options;
  const now = options.now ?? (() => Date.now());
  const hitsByKey = new Map<string, number[]>();
  let nextPruneAt = Number.NaN;

  return (key: string) => {
    const current = now();
    if (!(current < nextPruneAt)) {
      nextPruneAt = current + PRUNE_INTERVAL_MS;
      for (const [storedKey, hits] of hitsByKey) {
        if (hits.every((hit) => hit <= current - windowMs)) {
          hitsByKey.delete(storedKey);
        }
      }
    }

    const windowStart = current - windowMs;
    const hits = (hitsByKey.get(key) ?? []).filter((hit) => hit > windowStart);

    if (hits.length < limit) {
      hits.push(current);
      hitsByKey.set(key, hits);
      return {
        allowed: true,
        remaining: limit - hits.length,
        retryAfterSeconds: 0,
      };
    }

    // Denied requests do not record a hit: retrying must not deepen the wait.
    const oldestHit = hits[0] ?? current;
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((oldestHit + windowMs - current) / 1000)
      ),
    };
  };
}
