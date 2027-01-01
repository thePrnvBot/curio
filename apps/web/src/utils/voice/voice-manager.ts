import { Data, Effect } from "effect";

import { logger } from "../logger";
import { toSpokenNarration } from "./narration-text";
import type { VoicePreferences } from "./voice-cache";
import {
  readCachedUtterance,
  readCachedUtteranceKeys,
  readVoicePreferences,
  utteranceCacheKey,
  writeCachedUtterance,
} from "./voice-cache";
import { KOKORO_VOICE_CATALOG } from "./voice-catalog";
import { narrationLog } from "./voice-playback";
import type {
  VoiceCatalogEntry,
  VoiceRequestPriority,
  VoiceWorkerRequest,
  VoiceWorkerResponse,
} from "./voice-worker-protocol";

export type { VoiceGpuPreference, VoicePreferences } from "./voice-cache";

export type { VoiceCatalogEntry } from "./voice-worker-protocol";

export class VoiceSynthesisFailedError extends Data.TaggedError(
  "VoiceSynthesisFailedError"
)<{ readonly message: string }> {
  constructor(params: { message: string }) {
    super(params);
    this.name = "VoiceSynthesisFailedError";
  }
}

export function toVoiceSynthesisError(cause: unknown, fallbackMessage: string) {
  if (cause instanceof VoiceSynthesisFailedError) {
    return cause;
  }

  return new VoiceSynthesisFailedError({
    message: cause instanceof Error ? cause.message : fallbackMessage,
  });
}

export interface VoiceUtterance {
  /** Stable cache key (provider:voice:speed:hash) - also the playback
   * decode-cache key. Attached by the manager, not the provider. */
  readonly cacheKey: string;
  /** Narrated length in milliseconds (single WAV, per sentence). */
  readonly durationMs: number;
  readonly providerId: string;
  readonly sampleRate: number;
  readonly wav: ArrayBuffer;
}

/** What a provider renders; the manager attaches the cache key. */
export type SynthesizedUtterance = Omit<VoiceUtterance, "cacheKey">;

export interface VoiceProvider {
  readonly providerId: string;
  /** Lazily initialized; may download model weights on first call. */
  readonly synthesize: (
    text: string,
    preferences: {
      readonly priority: VoiceRequestPriority;
      readonly speed: number;
      readonly voiceId: string;
    }
  ) => Effect.Effect<SynthesizedUtterance, VoiceSynthesisFailedError>;
  /** Voice list; must not require model weights. Providers with static
   * metadata may return the catalog synchronously for instant first paint. */
  readonly listVoices: () =>
    | Promise<readonly VoiceCatalogEntry[]>
    | readonly VoiceCatalogEntry[];
}

export {
  readVoicePreferences,
  saveVoicePreferences,
  subscribeToVoicePreferences,
} from "./voice-cache";

export type VoiceManagerStatus =
  | { readonly kind: "idle" }
  | { readonly kind: "loading-model"; readonly percent: number }
  | { readonly kind: "synthesizing" }
  | { readonly kind: "voice-failed"; readonly message: string };

export type VoiceModelDownloadState =
  | { readonly kind: "idle" }
  | { readonly kind: "loading"; readonly percent: number }
  | { readonly kind: "ready" };

let currentStatus: VoiceManagerStatus = { kind: "idle" };
const statusListeners = new Set<(status: VoiceManagerStatus) => void>();

function setStatus(nextStatus: VoiceManagerStatus) {
  currentStatus = nextStatus;

  for (const listener of statusListeners) {
    listener(nextStatus);
  }
}

let modelDownloadState: VoiceModelDownloadState = { kind: "idle" };

const modelDownloadListeners = new Set<
  (state: VoiceModelDownloadState) => void
>();

function sameModelDownloadState(
  first: VoiceModelDownloadState,
  second: VoiceModelDownloadState
) {
  if (first.kind !== second.kind) {
    return false;
  }

  return (
    first.kind !== "loading" ||
    (second.kind === "loading" && first.percent === second.percent)
  );
}

function setModelDownloadState(nextState: VoiceModelDownloadState) {
  if (sameModelDownloadState(modelDownloadState, nextState)) {
    return;
  }

  modelDownloadState = nextState;

  for (const listener of modelDownloadListeners) {
    listener(nextState);
  }
}

/** Current model download state, so settings can render without a flash. */
export function getVoiceModelDownloadState() {
  return modelDownloadState;
}

export function subscribeToVoiceModelDownload(
  listener: (state: VoiceModelDownloadState) => void
) {
  modelDownloadListeners.add(listener);
  listener(modelDownloadState);

  return () => {
    modelDownloadListeners.delete(listener);
  };
}

export function getVoiceStatusSnapshot() {
  return currentStatus;
}

export function subscribeToVoiceStatus(
  listener: (status: VoiceManagerStatus) => void
) {
  statusListeners.add(listener);
  listener(currentStatus);

  return () => {
    statusListeners.delete(listener);
  };
}

let activeForegroundSessions = 0;

/** Marks narration as user-facing until the returned release is called. */
export function beginForegroundNarration() {
  activeForegroundSessions += 1;
  let released = false;

  return () => {
    if (released) {
      return;
    }

    released = true;
    activeForegroundSessions = Math.max(0, activeForegroundSessions - 1);
  };
}

export function isForegroundNarrationActive() {
  return activeForegroundSessions > 0;
}

let workerInstance: Worker | null = null;
let nextRequestId = 1;

const progressListeners = new Set<(percent: number) => void>();

const pendingRequests = new Map<
  number,
  {
    reject: (error: Error) => void;
    resolve: (receiver: VoiceWorkerResponse) => void;
  }
>();

const intentionallyStoppedFailures = new WeakSet<VoiceSynthesisFailedError>();

function rejectPendingRequests(failure: VoiceSynthesisFailedError) {
  for (const pending of pendingRequests.values()) {
    pending.reject(failure);
  }

  pendingRequests.clear();
}

function ensureWorker() {
  if (workerInstance !== null) {
    return workerInstance;
  }

  const worker = new Worker(
    new URL("kokoro-voice.worker.ts", import.meta.url),
    { type: "module" }
  );

  worker.addEventListener(
    "message",
    (event: MessageEvent<VoiceWorkerResponse>) => {
      const response = event.data;

      if (response.type === "model-progress") {
        setModelDownloadState({ kind: "loading", percent: response.percent });
        setStatus({ kind: "loading-model", percent: response.percent });

        for (const listener of progressListeners) {
          listener(response.percent);
        }

        return;
      }

      if (response.type === "model-ready") {
        setModelDownloadState({ kind: "ready" });

        if (currentStatus.kind === "loading-model") {
          setStatus({ kind: "idle" });
        }

        for (const listener of progressListeners) {
          listener(100);
        }

        return;
      }

      if (response.type === "warm-failed") {
        setModelDownloadState({ kind: "idle" });
        setStatus({
          kind: "voice-failed",
          message: response.message || "Voice model download failed",
        });

        return;
      }

      if (response.type === "synthesis") {
        const pendingRequest = pendingRequests.get(response.id);

        if (pendingRequest === undefined) {
          return;
        }

        pendingRequests.delete(response.id);

        if (response.ok) {
          pendingRequest.resolve(response);
        } else {
          if (modelDownloadState.kind === "loading") {
            setModelDownloadState({ kind: "idle" });
          }

          pendingRequest.reject(
            new VoiceSynthesisFailedError({
              message: response.message ?? "Kokoro speech failed",
            })
          );
        }
      }
    }
  );
  worker.addEventListener("error", (errorEvent: ErrorEvent) => {
    const failure = new VoiceSynthesisFailedError({
      message: errorEvent.message || "voice worker crashed",
    });

    try {
      worker.terminate();
    } catch (error: unknown) {
      console.warn("Failed to terminate crashed voice worker", error);
    }

    workerInstance = null;
    setModelDownloadState({ kind: "idle" });
    setStatus({ kind: "voice-failed", message: failure.message });
    rejectPendingRequests(failure);
  });

  const configureMessage: VoiceWorkerRequest = {
    gpuPreference: readVoicePreferences().gpuPreference,
    type: "configure",
  };

  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  worker.postMessage(configureMessage);
  workerInstance = worker;

  return worker;
}

function terminateWorker(reason: string) {
  const worker = workerInstance;
  workerInstance = null;

  if (worker !== null) {
    try {
      worker.terminate();
    } catch (error: unknown) {
      console.warn("Failed to terminate voice worker", error);
    }
  }

  const stoppedFailure = new VoiceSynthesisFailedError({
    message: `voice worker stopped: ${reason}`,
  });

  intentionallyStoppedFailures.add(stoppedFailure);
  rejectPendingRequests(stoppedFailure);
  setModelDownloadState({ kind: "idle" });
  setStatus({ kind: "idle" });
}

/** Starts the worker (and therefore the model download) without speaking,
 * so narration is ready before the learner opens a lesson. The app layout
 * calls this for the whole app session. */
export function warmVoiceWorker() {
  try {
    const worker = ensureWorker();

    if (modelDownloadState.kind === "idle") {
      setModelDownloadState({ kind: "loading", percent: 0 });
      setStatus({ kind: "loading-model", percent: 0 });
    }

    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    worker.postMessage({ type: "warm" });
  } catch (error: unknown) {
    setStatus({
      kind: "voice-failed",
      message: toVoiceSynthesisError(error, "voice worker failed").message,
    });
  }
}

/** The GPU setting is applied when a worker boots, so changing it needs a
 * fresh worker (model files stay cached by the browser). */
export function restartVoiceWorker(reason = "gpu preference changed") {
  terminateWorker(reason);
}

/** Used when the app shell unmounts so background synthesis does not keep
 * running. */
export function stopVoiceWorker(reason = "app closed") {
  terminateWorker(reason);
}

function postSynthesizeRequest(
  request: VoiceWorkerRequest & { type: "synthesize" }
) {
  return Effect.callback<VoiceWorkerResponse, VoiceSynthesisFailedError>(
    (resume) => {
      const worker = ensureWorker();
      pendingRequests.set(request.id, {
        reject: (error) => {
          resume(Effect.fail(toVoiceSynthesisError(error, "speech failed")));
        },
        resolve: (response) => {
          resume(Effect.succeed(response));
        },
      });

      try {
        // oxlint-disable-next-line unicorn/require-post-message-target-origin
        worker.postMessage(request);
      } catch (error: unknown) {
        pendingRequests.delete(request.id);
        resume(Effect.fail(toVoiceSynthesisError(error, "worker post failed")));
      }
    }
  );
}

export const KOKORO_WEB_PROVIDER_ID = "kokoro-web-v2";

export const kokoroWebVoiceProvider: VoiceProvider = {
  listVoices() {
    return KOKORO_VOICE_CATALOG;
  },

  providerId: KOKORO_WEB_PROVIDER_ID,

  synthesize: (text, preferences) =>
    Effect.gen(function* synthesizeVoice() {
      const requestId = nextRequestId;
      nextRequestId += 1;

      const response = yield* postSynthesizeRequest({
        id: requestId,
        priority: preferences.priority,
        speed: preferences.speed,
        text,
        type: "synthesize",
        voiceId: preferences.voiceId,
      });

      if (response.type !== "synthesis" || !response.ok) {
        return yield* Effect.fail(
          new VoiceSynthesisFailedError({
            message:
              response.type === "synthesis"
                ? response.message
                : "synthesis returned no audio",
          })
        );
      }

      return {
        providerId: KOKORO_WEB_PROVIDER_ID,
        wav: response.wav,
        durationMs: response.durationMs,
        sampleRate: response.sampleRate,
      };
    }),
};

const activeProvider = kokoroWebVoiceProvider;

let cachedVoiceCatalog: readonly VoiceCatalogEntry[] | null = null;

/** Synchronous catalog snapshot when the provider ships static metadata, so
 * the settings picker renders ready on its first frame instead of flashing a
 * loading option. */
export function getVoiceCatalogSnapshot() {
  const snapshot = activeProvider.listVoices();

  if (snapshot instanceof Promise) {
    return cachedVoiceCatalog;
  }

  cachedVoiceCatalog = snapshot;

  return snapshot;
}

export async function getVoiceCatalog() {
  const catalog = await activeProvider.listVoices();
  cachedVoiceCatalog = catalog;

  return catalog;
}

export function subscribeToModelProgress(listener: (percent: number) => void) {
  progressListeners.add(listener);

  return () => {
    progressListeners.delete(listener);
  };
}

/** Cache probe without any worker involvement: true when the sentence is
 * already stored, used by background sweeps to skip cheap work. */
export async function hasCachedUtterance(
  text: string,
  preferences: VoicePreferences
) {
  if (!preferences.enabled) {
    return false;
  }

  const spokenText = toSpokenNarration(text);

  if (spokenText === "") {
    return false;
  }

  try {
    const key = await utteranceCacheKey(activeProvider.providerId, spokenText, {
      speed: preferences.speed,
      voiceId: preferences.voiceId,
    });

    const cachedKeys = await Effect.runPromise(
      // oxlint-disable-next-line promise/valid-params
      Effect.catch(readCachedUtteranceKeys([key]), () =>
        Effect.succeed(new Set<string>())
      )
    );

    return cachedKeys.has(key);
  } catch {
    return false;
  }
}

const inFlightUtterances = new Map<string, Promise<VoiceUtterance | null>>();

const cacheWriteListeners = new Set<() => void>();

const CACHE_WRITE_NOTIFY_MS = 150;
let cacheWriteNotifyTimer: ReturnType<typeof setTimeout> | null = null;

function bumpCacheWriteVersion() {
  if (cacheWriteNotifyTimer !== null) {
    return;
  }

  cacheWriteNotifyTimer = setTimeout(() => {
    cacheWriteNotifyTimer = null;

    for (const listener of cacheWriteListeners) {
      listener();
    }
  }, CACHE_WRITE_NOTIFY_MS);
}

/** Fires on every fresh utterance persisted (player, background sweep, etc.),
 * so UI can show how many voice lines exist. */
export function subscribeToVoiceCacheWrites(listener: () => void) {
  cacheWriteListeners.add(listener);

  return () => {
    cacheWriteListeners.delete(listener);
  };
}

export async function countCachedUtterances(
  texts: readonly string[],
  preferences: VoicePreferences
) {
  if (!preferences.enabled || texts.length === 0) {
    return 0;
  }

  try {
    const keys = await Promise.all(
      texts.map(async (text) => {
        const spokenText = toSpokenNarration(text);

        return spokenText === ""
          ? null
          : await utteranceCacheKey(activeProvider.providerId, spokenText, {
              speed: preferences.speed,
              voiceId: preferences.voiceId,
            });
      })
    );

    const wantedKeys = new Set(
      keys.filter((key): key is string => key !== null)
    );

    const cachedKeys = await Effect.runPromise(
      // oxlint-disable-next-line promise/valid-params
      Effect.catch(readCachedUtteranceKeys([...wantedKeys]), () =>
        Effect.succeed(new Set<string>())
      )
    );

    return keys.filter((key) => key !== null && cachedKeys.has(key)).length;
  } catch {
    return 0;
  }
}

async function synthesizeUncached(
  key: string,
  text: string,
  preferences: VoicePreferences,
  priority: VoiceRequestPriority
) {
  const cached = await Effect.runPromise(
    // oxlint-disable-next-line promise/valid-params
    Effect.catch(readCachedUtterance(key), (cacheError) =>
      Effect.sync(() => {
        logger.warn("Voice cache unavailable", cacheError.message);

        return null;
      })
    )
  );

  if (cached !== null) {
    narrationLog(
      "cache hit:",
      key.slice(0, 40),
      `bytes=${cached.wav.byteLength}`,
      `durationMs=${cached.durationMs}`
    );

    return {
      cacheKey: key,
      durationMs: cached.durationMs,
      providerId: activeProvider.providerId,
      sampleRate: cached.sampleRate,
      wav: cached.wav,
    };
  }

  narrationLog(
    "cache miss, synthesizing:",
    key.slice(0, 40),
    JSON.stringify(text.slice(0, 60))
  );
  setStatus({ kind: "synthesizing" });
  const synthesisStartedAt = performance.now();

  try {
    const utterance = await Effect.runPromise(
      activeProvider.synthesize(text, {
        priority,
        speed: preferences.speed,
        voiceId: preferences.voiceId,
      })
    );

    const synthesisMs = Math.max(
      0,
      Math.round(performance.now() - synthesisStartedAt)
    );

    narrationLog(
      "synthesized:",
      `${synthesisMs}ms`,
      `${text.length} chars`,
      `${((text.length / Math.max(synthesisMs, 1)) * 1000).toFixed(1)} chars/s`,
      `bytes=${utterance.wav.byteLength}`,
      `durationMs=${utterance.durationMs}`,
      `sampleRate=${utterance.sampleRate}`
    );
    const textHash = key.split(":").at(-1) ?? "";
    void (async () => {
      try {
        await Effect.runPromise(
          writeCachedUtterance({
            createdAt: Date.now(),
            durationMs: utterance.durationMs,
            key,
            sampleRate: utterance.sampleRate,
            textHash,
            wav: utterance.wav,
          })
        );
        bumpCacheWriteVersion();
      } catch (cacheWriteError: unknown) {
        logger.warn(
          "Voice cache write failed",
          cacheWriteError instanceof Error
            ? cacheWriteError.message
            : cacheWriteError
        );
      }
    })();

    setStatus({ kind: "idle" });

    return { ...utterance, cacheKey: key };
  } catch (error: unknown) {
    const failure = toVoiceSynthesisError(error, "speech synthesis failed");

    if (intentionallyStoppedFailures.has(failure)) {
      narrationLog("synthesis cancelled:", failure.message);

      return null;
    }

    setStatus({ kind: "voice-failed", message: failure.message });
    logger.warn("Voice synthesis failed:", failure.message);

    return null;
  }
}

export async function getOrSynthesizeUtterance(
  text: string,
  preferences: VoicePreferences,
  priority: VoiceRequestPriority = isForegroundNarrationActive()
    ? "foreground"
    : "background"
) {
  if (!preferences.enabled) {
    return null;
  }

  const spokenText = toSpokenNarration(text);

  if (spokenText === "") {
    return null;
  }

  const request = (async () => {
    const key = await utteranceCacheKey(activeProvider.providerId, spokenText, {
      speed: preferences.speed,
      voiceId: preferences.voiceId,
    });

    const pending = inFlightUtterances.get(key);

    if (pending !== undefined) {
      return await pending;
    }

    const synthesis = (async () => {
      try {
        return await synthesizeUncached(key, spokenText, preferences, priority);
      } finally {
        inFlightUtterances.delete(key);
      }
    })();

    inFlightUtterances.set(key, synthesis);

    return await synthesis;
  })();

  return await request;
}
