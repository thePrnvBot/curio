/**
 * One error identity → one toast. Repeated identical messages inside a short
 * window collapse into the first toast instead of stacking duplicates: stream
 * failures re-fire per reconnection and shared queries re-error per route,
 * and none of those deserve a second identical toast.
 */

const DEFAULT_TOAST_DEDUPE_WINDOW_MS = 4000;

/** Bound on remembered keys so a long session cannot grow the map forever. */
const MAX_TRACKED_TOAST_KEYS = 64;

const shownAtByKey = new Map<string, number>();

function pruneExpiredToastKeys(nowMs: number, windowMs: number): void {
  for (const [key, shownAt] of shownAtByKey) {
    if (nowMs - shownAt >= windowMs) {
      shownAtByKey.delete(key);
    }
  }
}

/**
 * Records `key` as shown and reports whether a toast for it should actually
 * render: true the first time a key is seen (or after its window elapsed),
 * false while an identical toast is still fresh.
 */
export function shouldShowToast(
  key: string,
  windowMs: number = DEFAULT_TOAST_DEDUPE_WINDOW_MS,
  nowMs: number = Date.now()
): boolean {
  const shownAt = shownAtByKey.get(key);
  if (shownAt !== undefined && nowMs - shownAt < windowMs) {
    return false;
  }
  shownAtByKey.set(key, nowMs);
  if (shownAtByKey.size > MAX_TRACKED_TOAST_KEYS) {
    pruneExpiredToastKeys(nowMs, windowMs);
  }
  return true;
}

/** Clears the dedupe memory; used by tests and session resets. */
export function resetToastDedupe(): void {
  shownAtByKey.clear();
}
