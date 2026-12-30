
import { createSlidingWindowLimiter } from "@curio/api/infrastructure/rate-limiter";
import type { SlidingWindowRateLimiter } from "@curio/api/infrastructure/rate-limiter";

export interface RateLimitWindow {
  /** Maximum number of requests allowed in the window. */
  readonly limit: number;
  /** Window size in milliseconds. */
  readonly windowMs: number;
}

const limiters = new Map<string, SlidingWindowRateLimiter>();

interface RateLimitResult {
  readonly allowed: boolean;
  readonly headers: Record<string, string>;
}

function limiterFor(limit: number, windowMs: number) {
  const key = `${limit}:${windowMs}`;
  let limiter = limiters.get(key);

  if (limiter === undefined) {
    limiter = createSlidingWindowLimiter({ limit, windowMs });
    limiters.set(key, limiter);
  }

  return limiter;
}

/** Check whether a request is allowed and return headers for the client. */
export function checkRateLimit(key: string, { limit, windowMs }: RateLimitWindow) {
  const decision = limiterFor(limit, windowMs)(key);
  const nowSeconds = Math.floor(Date.now() / 1000);

  const resetSeconds = decision.allowed
    ? Math.ceil((Date.now() + windowMs) / 1000)
    : nowSeconds + decision.retryAfterSeconds;

  const result: RateLimitResult = {
    allowed: decision.allowed,
    headers: {
      "RateLimit-Limit": String(limit),
      "RateLimit-Remaining": String(decision.remaining),
      "RateLimit-Reset": String(resetSeconds),
    },
  };

  return result;
}

export function rateLimitResponse(headers: Record<string, string>) {
  const reset = headers["RateLimit-Reset"];
  const resetSeconds = reset === undefined ? Number.NaN : Number(reset);

  const retryAfter = Number.isFinite(resetSeconds)
    ? String(Math.max(1, resetSeconds - Math.floor(Date.now() / 1000)))
    : null;

  const responseHeaders = new Headers(headers);

  if (retryAfter !== null) {
    responseHeaders.set("Retry-After", retryAfter);
  }

  return Response.json(
    { error: "Rate limit exceeded. Please slow down." },
    {
      headers: responseHeaders,
      status: 429,
    }
  );
}
