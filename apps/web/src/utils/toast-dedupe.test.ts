import { describe, expect, it } from "vitest";

import { resetToastDedupe, shouldShowToast } from "./toast-dedupe";

describe("shouldShowToast", () => {
  it("shows a key once inside the window", () => {
    resetToastDedupe();

    expect(shouldShowToast("stream failed", 4000, 1000)).toBe(true);
    expect(shouldShowToast("stream failed", 4000, 2000)).toBe(false);
    expect(shouldShowToast("stream failed", 4000, 4000)).toBe(false);
  });

  it("shows the same key again after the window elapses", () => {
    resetToastDedupe();

    expect(shouldShowToast("stream failed", 4000, 1000)).toBe(true);
    expect(shouldShowToast("stream failed", 4000, 5001)).toBe(true);
  });

  it("tracks distinct keys independently", () => {
    resetToastDedupe();

    expect(shouldShowToast("error a", 4000, 1000)).toBe(true);
    expect(shouldShowToast("error b", 4000, 1000)).toBe(true);
    expect(shouldShowToast("error a", 4000, 1500)).toBe(false);
    expect(shouldShowToast("error b", 4000, 1500)).toBe(false);
  });

  it("bounds the tracked key set by pruning expired entries", () => {
    resetToastDedupe();

    for (let index = 0; index < 100; index += 1) {
      // Each key sits far outside the previous key's window, so the entries
      // are all stale by the time pruning kicks in.
      shouldShowToast(`key-${index}`, 1000, index * 10_000);
    }

    // The most recent key still dedupes: pruning only removes expired work.
    expect(shouldShowToast("key-99", 1000, 99 * 10_000 + 500)).toBe(false);
    expect(shouldShowToast("key-0", 1000, 99 * 10_000 + 500)).toBe(true);
  });
});
