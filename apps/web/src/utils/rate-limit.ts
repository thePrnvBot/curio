import { createSlidingWindowLimiter } from "@curio/api/server";
import type { SlidingWindowRateLimiter } from "@curio/api/server";

import { withSecurityHeaders } from "./security-headers";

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

/** Shared 429 builder for every rate-limited API route. */
export function rateLimitResponse(
  headers: Record<string, string>,
  message: string
) {
  const reset = headers["RateLimit-Reset"];
  const resetSeconds = reset === undefined ? Number.NaN : Number(reset);

  const retryAfter = Number.isFinite(resetSeconds)
    ? String(Math.max(1, resetSeconds - Math.floor(Date.now() / 1000)))
    : null;

  const responseHeaders = new Headers(headers);

  if (retryAfter !== null) {
    responseHeaders.set("Retry-After", retryAfter);
  }

  const error =
    retryAfter === null
      ? `${message} — give it a moment, then try again.`
      : `${message} — try again in ${retryAfter} second${
          retryAfter === "1" ? "" : "s"
        }.`;

  return withSecurityHeaders(
    Response.json(
      { error },
      {
        headers: responseHeaders,
        status: 429,
      }
    )
  );
}
