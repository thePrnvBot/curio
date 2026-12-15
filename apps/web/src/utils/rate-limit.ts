/**
 * Sliding-window rate limiter adapter for server routes.
 *
 * The window bookkeeping comes from the shared API package limiter so the
 * HTTP routes and tRPC procedures enforce the exact same algorithm (a true
 * sliding window that frees one allowance as each hit ages out, rather than a
 * fixed bucket that lets a burst through on each boundary).
 *
 * In production with multiple server instances swap this for a shared store
 * (Redis, Postgres, or an edge KV). The local map is acceptable for a
 * single-node deployment and keeps the failure path simple.
 */

import { createSlidingWindowLimiter } from "@curio/api/infrastructure/rate-limiter";
import type { SlidingWindowRateLimiter } from "@curio/api/infrastructure/rate-limiter";

export interface RateLimitWindow {
  /** Maximum number of requests allowed in the window. */
  readonly limit: number;
  /** Window size in milliseconds. */
  readonly windowMs: number;
}

const limiters = new Map<string, SlidingWindowRateLimiter>();

function limiterFor(limit: number, windowMs: number): SlidingWindowRateLimiter {
  const key = `${limit}:${windowMs}`;
  let limiter = limiters.get(key);
  if (limiter === undefined) {
    limiter = createSlidingWindowLimiter({ limit, windowMs });
    limiters.set(key, limiter);
  }
  return limiter;
}

/** Check whether a request is allowed and return headers for the client. */
export function checkRateLimit(
  key: string,
  { limit, windowMs }: RateLimitWindow
): { allowed: boolean; headers: Record<string, string> } {
  const decision = limiterFor(limit, windowMs)(key);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const resetSeconds = decision.allowed
    ? Math.ceil((Date.now() + windowMs) / 1000)
    : nowSeconds + decision.retryAfterSeconds;

  return {
    allowed: decision.allowed,
    headers: {
      "RateLimit-Limit": String(limit),
      "RateLimit-Remaining": String(decision.remaining),
      "RateLimit-Reset": String(resetSeconds),
    },
  };
}

export function rateLimitResponse(headers: Record<string, string>): Response {
  const reset = headers["RateLimit-Reset"];
  const resetSeconds = reset === undefined ? Number.NaN : Number(reset);
  const retryAfter = Number.isFinite(resetSeconds)
    ? String(Math.max(1, resetSeconds - Math.floor(Date.now() / 1000)))
    : undefined;
  return Response.json(
    { error: "Rate limit exceeded. Please slow down." },
    {
      headers: {
        ...headers,
        ...(retryAfter === undefined ? {} : { "Retry-After": retryAfter }),
      },
      status: 429,
    }
  );
}
