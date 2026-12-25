/**
 * Keeps the screen awake while a guided lesson plays.
 *
 * A narrated lesson easily outlasts the OS idle timer, and a screen that dims or
 * locks stops playback mid-sentence. The Screen Wake Lock API drops the lock
 * whenever the page is hidden, so the keeper re-requests it when the learner
 * comes back. Everything degrades silently: no API, a hidden tab, or a refused
 * request (permissions policy, battery saver) just leaves normal idle behavior.
 */

import { logger } from "./logger";

export interface WakeLockSentinelLike {
  readonly released: boolean;
  readonly addEventListener: (type: "release", listener: () => void) => void;
  readonly release: () => Promise<void>;
}

/** The browser pieces `holdScreenAwake` needs, injected so it stays testable. */
export interface WakeLockSource {
  readonly request: () => Promise<WakeLockSentinelLike>;
  readonly isVisible: () => boolean;
  /** Calls `listener` whenever the page becomes visible again. */
  readonly subscribe: (listener: () => void) => () => void;
}

const SCREEN_WAKE_LOCK = "screen";

/** Only the sliver of the API this module uses. */
interface WakeLockRequest {
  readonly request: (type: "screen") => Promise<WakeLockSentinelLike>;
}

// Swallows rejected cleanup calls where there is nothing to recover from.
const ignoreError = (error?: unknown): void => {
  logger.debug("wake lock cleanup rejected", error);
};

export function browserWakeLockSource(
  navigatorLike: Navigator | undefined = typeof navigator === "undefined"
    ? undefined
    : navigator,
  documentLike: Document | undefined = typeof document === "undefined"
    ? undefined
    : document
): WakeLockSource | null {
  if (navigatorLike === undefined || documentLike === undefined) {
    return null;
  }
  // Cast through unknown: lib.dom already declares `Navigator.wakeLock`, and
  // this module only needs its `request` method.
  const { wakeLock } = navigatorLike as unknown as {
    readonly wakeLock?: WakeLockRequest;
  };
  if (wakeLock === undefined) {
    return null;
  }
  return {
    isVisible: () => documentLike.visibilityState === "visible",
    request: () => wakeLock.request(SCREEN_WAKE_LOCK),
    subscribe: (listener) => {
      const onVisibilityChange = (): void => {
        if (documentLike.visibilityState === "visible") {
          listener();
        }
      };
      documentLike.addEventListener("visibilitychange", onVisibilityChange);
      return () => {
        documentLike.removeEventListener(
          "visibilitychange",
          onVisibilityChange
        );
      };
    },
  };
}

/**
 * Holds one screen wake lock until the returned cleanup runs. Acquiring is
 * idempotent and self-healing: a lock the system revoked (or the browser
 * released on tab hide) is re-requested the next time the page is visible.
 */
export function holdScreenAwake(source: WakeLockSource | null): () => void {
  if (source === null) {
    return ignoreError;
  }
  let sentinel: WakeLockSentinelLike | null = null;
  let requestInFlight = false;
  let disposed = false;

  const acquire = (): void => {
    if (
      disposed ||
      sentinel !== null ||
      requestInFlight ||
      !source.isVisible()
    ) {
      return;
    }
    requestInFlight = true;
    void (async () => {
      try {
        const next = await source.request();
        if (disposed) {
          await next.release().catch(ignoreError);
          return;
        }
        sentinel = next;
        next.addEventListener("release", () => {
          if (sentinel === next) {
            sentinel = null;
          }
        });
      } catch {
        // Refused (permissions policy, battery saver): normal idle behavior.
      } finally {
        requestInFlight = false;
      }
    })();
  };

  acquire();
  const unsubscribe = source.subscribe(acquire);
  return () => {
    disposed = true;
    unsubscribe();
    const current = sentinel;
    sentinel = null;
    void current?.release().catch(ignoreError);
  };
}
