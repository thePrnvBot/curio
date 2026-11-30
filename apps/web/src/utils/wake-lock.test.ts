import { describe, expect, it, vi } from "vitest";

import { holdScreenAwake } from "./wake-lock";
import type { WakeLockSentinelLike, WakeLockSource } from "./wake-lock";

interface FakeSentinel {
  readonly sentinel: WakeLockSentinelLike;
  /** Fires the browser's `release` event, as a revocation or tab hide would. */
  readonly revoke: () => void;
}

function fakeSentinel(): FakeSentinel {
  const listeners: (() => void)[] = [];
  return {
    revoke: () => {
      for (const listener of listeners) {
        listener();
      }
    },
    sentinel: {
      addEventListener: (type, listener) => {
        if (type === "release") {
          listeners.push(listener);
        }
      },
      release: vi.fn(() => Promise.resolve()),
      released: false,
    },
  };
}

function fakeSource(
  options: {
    readonly visible?: boolean;
    readonly request?: () => Promise<WakeLockSentinelLike>;
  } = {}
): {
  source: WakeLockSource;
  request: ReturnType<typeof vi.fn>;
  setVisible: (visible: boolean) => void;
  becameVisible: () => void;
} {
  let visible = options.visible ?? true;
  let listener: (() => void) | null = null;
  const request = vi.fn(
    options.request ?? (() => Promise.resolve(fakeSentinel().sentinel))
  );
  return {
    becameVisible: () => {
      listener?.();
    },
    request,
    setVisible: (next) => {
      visible = next;
    },
    source: {
      isVisible: () => visible,
      request,
      subscribe: (subscriber) => {
        listener = subscriber;
        return () => {
          listener = null;
        };
      },
    },
  };
}

/** Waits for the fire-and-forget acquire promise to settle. */
function flush(): Promise<void> {
  return Promise.resolve();
}

describe("holdScreenAwake", () => {
  it("requests a lock while the page is visible and releases it on cleanup", async () => {
    const { sentinel } = fakeSentinel();
    const harness = fakeSource({
      request: () => Promise.resolve(sentinel),
    });

    const release = holdScreenAwake(harness.source);
    await flush();

    expect(harness.request).toHaveBeenCalledTimes(1);
    release();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
  });

  it("does not request while the page is hidden", async () => {
    const harness = fakeSource({ visible: false });

    const release = holdScreenAwake(harness.source);
    await flush();

    expect(harness.request).not.toHaveBeenCalled();
    release();
  });

  it("re-requests after the browser dropped the lock", async () => {
    const { sentinel, revoke } = fakeSentinel();
    const harness = fakeSource({ request: () => Promise.resolve(sentinel) });

    const release = holdScreenAwake(harness.source);
    await flush();
    expect(harness.request).toHaveBeenCalledTimes(1);

    // Hiding the tab releases the lock; coming back asks for a fresh one.
    revoke();
    harness.becameVisible();
    await flush();
    expect(harness.request).toHaveBeenCalledTimes(2);
    release();
  });

  it("acquires once the page becomes visible", async () => {
    const harness = fakeSource({ visible: false });

    const release = holdScreenAwake(harness.source);
    await flush();
    expect(harness.request).not.toHaveBeenCalled();

    harness.setVisible(true);
    harness.becameVisible();
    await flush();
    expect(harness.request).toHaveBeenCalledTimes(1);
    release();
  });

  it("does not stack requests while a lock is already held", async () => {
    const harness = fakeSource();

    const release = holdScreenAwake(harness.source);
    await flush();
    harness.becameVisible();
    harness.becameVisible();
    await flush();

    expect(harness.request).toHaveBeenCalledTimes(1);
    release();
  });

  it("swallows a refused request", async () => {
    const harness = fakeSource({
      request: () => Promise.reject(new Error("permissions policy")),
    });

    expect(() => holdScreenAwake(harness.source)).not.toThrow();
    await flush();
  });

  it("releases a lock that arrives after cleanup", async () => {
    const { sentinel } = fakeSentinel();
    let resolveRequest: ((value: WakeLockSentinelLike) => void) | undefined;
    // oxlint-disable-next-line promise/avoid-new -- a manually resolved promise models a request that is still pending
    const pending = new Promise<WakeLockSentinelLike>((resolve) => {
      resolveRequest = resolve;
    });
    const harness = fakeSource({ request: () => pending });

    const release = holdScreenAwake(harness.source);
    release();
    resolveRequest?.(sentinel);
    await flush();

    expect(sentinel.release).toHaveBeenCalledTimes(1);
  });

  it("is a no-op without a source", () => {
    expect(() => holdScreenAwake(null)()).not.toThrow();
  });
});
