import { useCallback, useSyncExternalStore } from "react";

/** Per-player playback progress kept outside React state so the 60fps
 * narration loop only re-renders the leaves that consume the value (the
 * transcript, the chapter rail and the completion block). */
export interface StepProgressStore {
  readonly getSnapshot: () => number;
  readonly set: (progress: number) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createStepProgressStore() {
  let progress = 0;
  const listeners = new Set<() => void>();

  const store: StepProgressStore = {
    getSnapshot: () => progress,
    set(nextProgress) {
      if (nextProgress === progress) {
        return;
      }

      progress = nextProgress;

      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener) {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };

  return store;
}

export function useStepProgress(store: StepProgressStore) {
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot
  );
}

export function useStepProgressSelector<TSnapshot>(
  store: StepProgressStore,
  select: (progress: number) => TSnapshot
) {
  const getSnapshot = useCallback(
    () => select(store.getSnapshot()),
    [select, store]
  );

  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
