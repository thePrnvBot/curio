import { afterEach, describe, expect, it, vi } from "vitest";

import { checkRateLimit, rateLimitResponse } from "./rate-limit";

describe("rate-limit", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows requests under the limit", () => {
    vi.useFakeTimers();
    const result = checkRateLimit("user-1", { limit: 3, windowMs: 60_000 });
    expect(result.allowed).toBe(true);
    expect(Number(result.headers["RateLimit-Remaining"])).toBe(2);
  });

  it("blocks requests over the limit and reports Retry-After", () => {
    vi.useFakeTimers();
    const window = { limit: 2, windowMs: 60_000 };
    expect(checkRateLimit("user-2", window).allowed).toBe(true);
    expect(checkRateLimit("user-2", window).allowed).toBe(true);
    const blocked = checkRateLimit("user-2", window);
    expect(blocked.allowed).toBe(false);
    expect(Number(blocked.headers["RateLimit-Remaining"])).toBe(0);
    const resetSeconds = Number(blocked.headers["RateLimit-Reset"]);
    expect(resetSeconds - Math.floor(Date.now() / 1000)).toBeGreaterThanOrEqual(
      59
    );
  });

  it("frees one allowance as the oldest hit ages out (sliding window)", () => {
    vi.useFakeTimers();
    const window = { limit: 2, windowMs: 60_000 };
    expect(checkRateLimit("user-slide", window).allowed).toBe(true);

    vi.advanceTimersByTime(59_000);
    expect(checkRateLimit("user-slide", window).allowed).toBe(true);
    expect(checkRateLimit("user-slide", window).allowed).toBe(false);

    // At t=61s the first hit aged out, so exactly one allowance is back even
    // though the second hit still has most of its window left. A fixed
    // bucket would have reset the whole count and allowed two more.
    vi.advanceTimersByTime(2000);
    expect(checkRateLimit("user-slide", window).allowed).toBe(true);
    expect(checkRateLimit("user-slide", window).allowed).toBe(false);
  });

  it("resets after the full window passes", () => {
    vi.useFakeTimers();
    const window = { limit: 1, windowMs: 60_000 };
    expect(checkRateLimit("user-3", window).allowed).toBe(true);
    expect(checkRateLimit("user-3", window).allowed).toBe(false);

    vi.advanceTimersByTime(60_001);
    expect(checkRateLimit("user-3", window).allowed).toBe(true);
  });

  it("produces a 429 response", () => {
    const response = rateLimitResponse({ "RateLimit-Limit": "5" });
    expect(response.status).toBe(429);
  });
});
