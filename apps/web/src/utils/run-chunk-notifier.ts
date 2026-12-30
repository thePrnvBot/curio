const waiters = new Map<string, Set<() => void>>();

interface PendingRunChunkWaiter {
  timer?: ReturnType<typeof setTimeout> | undefined;
}

/** Wakes every tail currently waiting for this run's chunks. */
export function notifyRunChunk(runId: string) {
  const listeners = waiters.get(runId);

  if (listeners === undefined) {
    return;
  }

  waiters.delete(runId);

  for (const resolve of listeners) {
    resolve();
  }
}

/**
 * Resolves when the run is notified or after `timeoutMs`, whichever comes
 * first. An optional abort signal cleans the waiter up immediately when the
 * consuming stream is interrupted (for example, the client disconnected).
 */
export async function waitForRunChunk(
  runId: string,
  timeoutMs: number,
  signal?: AbortSignal
) {
  // oxlint-disable-next-line promise/avoid-new
  await new Promise<void>((resolve) => {
    let settled = false;
    const pending: PendingRunChunkWaiter = {};

    const finish = () => {
      if (settled) {
        return;
      }

      settled = true;

      if (pending.timer !== undefined) {
        clearTimeout(pending.timer);
      }

      signal?.removeEventListener("abort", finish);
      const listeners = waiters.get(runId);
      listeners?.delete(finish);

      if (listeners?.size === 0) {
        waiters.delete(runId);
      }

      resolve();
    };

    if (signal?.aborted === true) {
      finish();

      return;
    }

    pending.timer = setTimeout(finish, timeoutMs);
    signal?.addEventListener("abort", finish, { once: true });
    const listeners = waiters.get(runId) ?? new Set<() => void>();
    listeners.add(finish);
    waiters.set(runId, listeners);
  });
}

/** Number of tails currently waiting on a run; used by tests to catch leaks. */
export function pendingRunChunkWaiterCount(runId: string) {
  return waiters.get(runId)?.size ?? 0;
}
