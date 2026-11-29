import { describe, expect, it } from "vitest";

import { createSlidingWindowLimiter } from "./rate-limiter";

describe("createSlidingWindowLimiter", () => {
  it("allows up to the limit inside one window", () => {
    const current = 0;
    const limiter = createSlidingWindowLimiter({
      limit: 2,
      now: () => current,
      windowMs: 10_000,
    });

    expect(limiter("user-1")).toMatchObject({
      allowed: true,
      remaining: 1,
    });
    expect(limiter("user-1")).toMatchObject({
      allowed: true,
      remaining: 0,
    });
    expect(limiter("user-1").allowed).toBe(false);
  });

  it("denies with the seconds until the oldest hit expires", () => {
    let current = 0;
    const limiter = createSlidingWindowLimiter({
      limit: 1,
      now: () => current,
      windowMs: 10_000,
    });

    limiter("user-1");
    current += 2000;
    expect(limiter("user-1")).toMatchObject({
      allowed: false,
      retryAfterSeconds: 8,
    });
  });

  it("never reports a zero-second retry", () => {
    let current = 0;
    const limiter = createSlidingWindowLimiter({
      limit: 1,
      now: () => current,
      windowMs: 10_000,
    });

    limiter("user-1");
    current += 9999;
    expect(limiter("user-1").retryAfterSeconds).toBe(1);
  });

  it("slides: a hit that aged out frees an allowance", () => {
    let current = 0;
    const limiter = createSlidingWindowLimiter({
      limit: 2,
      now: () => current,
      windowMs: 10_000,
    });

    // Two hits at t=0 and t=9 fill the window.
    limiter("user-1");
    current += 9000;
    limiter("user-1");
    expect(limiter("user-1").allowed).toBe(false);

    // At t=10.5 the t=0 hit has aged out, so one allowance is back.
    current += 1500;
    expect(limiter("user-1")).toMatchObject({
      allowed: true,
      remaining: 0,
    });
  });

  it("denied requests do not extend the wait", () => {
    let current = 0;
    const limiter = createSlidingWindowLimiter({
      limit: 1,
      now: () => current,
      windowMs: 10_000,
    });

    limiter("user-1");
    current += 5000;
    expect(limiter("user-1")).toMatchObject({
      allowed: false,
      retryAfterSeconds: 5,
    });

    // Hammering for 4 more seconds must not push the reset further out.
    current += 4000;
    expect(limiter("user-1")).toMatchObject({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it("tracks keys independently", () => {
    const current = 0;
    const limiter = createSlidingWindowLimiter({
      limit: 1,
      now: () => current,
      windowMs: 10_000,
    });

    expect(limiter("user-1").allowed).toBe(true);
    expect(limiter("user-2").allowed).toBe(true);
    expect(limiter("user-1").allowed).toBe(false);
    expect(limiter("user-2").allowed).toBe(false);
  });
});
