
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

interface WakeLockRequest {
  readonly request: (type: "screen") => Promise<WakeLockSentinelLike>;
}

const ignoreError = (error?: Error) => {
  logger.debug("wake lock cleanup rejected", error);
};

export function browserWakeLockSource(
  navigatorLike: Navigator | undefined = typeof navigator === "undefined"
    ? undefined
    : navigator,
  documentLike: Document | undefined = typeof document === "undefined"
    ? undefined
    : document
) {
  if (navigatorLike === undefined || documentLike === undefined) {
    return null;
  }

  // SAFETY: the Screen Wake Lock API exposes wakeLock on Navigator, which some DOM lib versions omit.
  const { wakeLock } = navigatorLike as Navigator & {
    readonly wakeLock?: WakeLockRequest;
  };

  if (wakeLock === undefined) {
    return null;
  }

  const source: WakeLockSource = {
    isVisible: () => documentLike.visibilityState === "visible",
    request: async () => await wakeLock.request(SCREEN_WAKE_LOCK),
    subscribe: (listener) => {
      const onVisibilityChange = () => {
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

  return source;
}

/**
 * Holds one screen wake lock until the returned cleanup runs. Acquiring is
 * idempotent and self-healing: a lock the system revoked (or the browser
 * released on tab hide) is re-requested the next time the page is visible.
 */
export function holdScreenAwake(source: WakeLockSource | null) {
  if (source === null) {
    return ignoreError;
  }

  let sentinel: WakeLockSentinelLike | null = null;
  let requestInFlight = false;
  let disposed = false;

  const acquire = () => {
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
      } catch (error: unknown) {
        logger.warn("Failed to acquire screen wake lock", error);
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
