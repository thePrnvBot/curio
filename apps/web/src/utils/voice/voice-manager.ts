/**
 * Provider-agnostic narration voice abstraction, so the guided explanation
 * player never knows which engine renders the voice lines. The first
 * implementation is Kokoro-82M in a dedicated web worker; later providers
 * (Piper, Chatterbox, Web Speech, or a server TTS tier) implement the same
 * three functions and are swapped via the preference's provider id.
 */

import { Effect } from "effect";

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

export class VoiceSynthesisFailedError extends Error {
  readonly _tag = "VoiceSynthesisFailedError";

  constructor(params: { message: string }) {
    super(params.message);
    this.name = "VoiceSynthesisFailedError";
  }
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

/* --------------------------------- manager --------------------------------- */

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

function setStatus(nextStatus: VoiceManagerStatus): void {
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
): boolean {
  if (first.kind !== second.kind) {
    return false;
  }
  return (
    first.kind !== "loading" ||
    (second.kind === "loading" && first.percent === second.percent)
  );
}

function setModelDownloadState(nextState: VoiceModelDownloadState): void {
  if (sameModelDownloadState(modelDownloadState, nextState)) {
    return;
  }
  modelDownloadState = nextState;
  for (const listener of modelDownloadListeners) {
    listener(nextState);
  }
}

/** Current model download state, so settings can render without a flash. */
export function getVoiceModelDownloadState(): VoiceModelDownloadState {
  return modelDownloadState;
}

export function subscribeToVoiceModelDownload(
  listener: (state: VoiceModelDownloadState) => void
): () => void {
  modelDownloadListeners.add(listener);
  listener(modelDownloadState);
  return () => {
    modelDownloadListeners.delete(listener);
  };
}

export function subscribeToVoiceStatus(
  listener: (status: VoiceManagerStatus) => void
): () => void {
  statusListeners.add(listener);
  listener(currentStatus);
  return () => {
    statusListeners.delete(listener);
  };
}

/* --------------------------- foreground priority --------------------------- */

/**
 * Number of user-facing narration sessions (a lesson step being spoken). The
 * background prefill sweep polls `isForegroundNarrationActive()` between lines
 * and steps aside, so pressing Play never queues behind site-wide prefetch
 * work. Inference cannot be preempted once running, but the next line can.
 */
let activeForegroundSessions = 0;

/** Marks narration as user-facing until the returned release is called. */
export function beginForegroundNarration(): () => void {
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

export function isForegroundNarrationActive(): boolean {
  return activeForegroundSessions > 0;
}

/* ------------------------------ worker plumbing ------------------------------ */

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

/** Reject every in-flight request after the worker went away, so callers do
 * not hang forever waiting for a worker that will never answer. */
function rejectPendingRequests(failure: VoiceSynthesisFailedError): void {
  for (const pending of pendingRequests.values()) {
    pending.reject(failure);
  }
  pendingRequests.clear();
}

function ensureWorker(): Worker {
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
      if (response.type === "synthesis") {
        const pendingRequest = pendingRequests.get(response.id);
        if (pendingRequest === undefined) {
          return;
        }
        pendingRequests.delete(response.id);
        if (response.ok) {
          pendingRequest.resolve(response);
        } else {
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
    // The worker is dead — drop it so the next synthesis spins up a fresh
    // worker instead of posting into a void (which would hang forever).
    try {
      worker.terminate();
    } catch {
      // noop guard
    }
    workerInstance = null;
    setModelDownloadState({ kind: "idle" });
    setStatus({ kind: "voice-failed", message: failure.message });
    rejectPendingRequests(failure);
  });
  // Configuration must reach the worker before its first synthesis (message
  // order is preserved), so the chosen GPU is used for the initial load.
  const configureMessage: VoiceWorkerRequest = {
    gpuPreference: readVoicePreferences().gpuPreference,
    type: "configure",
  };
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  worker.postMessage(configureMessage);
  workerInstance = worker;
  return worker;
}

function terminateWorker(reason: string): void {
  const worker = workerInstance;
  workerInstance = null;
  if (worker !== null) {
    try {
      worker.terminate();
    } catch {
      // noop guard: a worker that already crashed is already gone
    }
  }
  rejectPendingRequests(
    new VoiceSynthesisFailedError({
      message: `voice worker stopped: ${reason}`,
    })
  );
  setModelDownloadState({ kind: "idle" });
  setStatus({ kind: "idle" });
}

/** Starts the worker (and therefore the model download) without speaking,
 * so narration is ready before the learner opens a lesson. The auth layout
 * calls this for the whole logged-in session. */
export function warmVoiceWorker(): void {
  try {
    const worker = ensureWorker();
    if (modelDownloadState.kind === "idle") {
      // Fresh worker: show feedback immediately while the worker resolves its
      // adapter and begins the cached or remote load.
      setModelDownloadState({ kind: "loading", percent: 0 });
      setStatus({ kind: "loading-model", percent: 0 });
    }
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    worker.postMessage({ type: "warm" });
  } catch (error: unknown) {
    setStatus({
      kind: "voice-failed",
      message: error instanceof Error ? error.message : "voice worker failed",
    });
  }
}

/** The GPU setting is applied when a worker boots, so changing it needs a
 * fresh worker (model files stay cached by the browser). */
export function restartVoiceWorker(reason = "gpu preference changed"): void {
  terminateWorker(reason);
}

/** Used when the authenticated shell unmounts (logout) so background
 * synthesis does not keep running for a signed-out user. */
export function stopVoiceWorker(reason = "signed out"): void {
  terminateWorker(reason);
}

function postSynthesizeRequest(
  request: VoiceWorkerRequest & { type: "synthesize" }
): Effect.Effect<VoiceWorkerResponse, VoiceSynthesisFailedError> {
  return Effect.callback<VoiceWorkerResponse, VoiceSynthesisFailedError>(
    (resume) => {
      const worker = ensureWorker();
      pendingRequests.set(request.id, {
        reject: (error) =>
          resume(
            Effect.fail(
              error instanceof VoiceSynthesisFailedError
                ? error
                : new VoiceSynthesisFailedError({
                    message:
                      error instanceof Error ? error.message : "speech failed",
                  })
            )
          ),
        resolve: (response) => resume(Effect.succeed(response)),
      });
      try {
        // oxlint-disable-next-line unicorn/require-post-message-target-origin
        worker.postMessage(request);
      } catch (error: unknown) {
        pendingRequests.delete(request.id);
        resume(
          Effect.fail(
            new VoiceSynthesisFailedError({
              message:
                error instanceof Error ? error.message : "worker post failed",
            })
          )
        );
      }
    }
  );
}

/* -------------------------------- provider --------------------------------- */

// The v2 suffix orphans every cached utterance synthesized by the old
// WebGPU engine, whose waveforms were garbled noise.
export const KOKORO_WEB_PROVIDER_ID = "kokoro-web-v2";

export const kokoroWebVoiceProvider: VoiceProvider = {
  listVoices(): readonly VoiceCatalogEntry[] {
    // The catalog is static published metadata - no worker round-trip
    // needed, so the picker renders instantly without waking the engine.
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
      if (response.type !== "synthesis" || response.ok === false) {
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
export function getVoiceCatalogSnapshot(): readonly VoiceCatalogEntry[] | null {
  const snapshot = activeProvider.listVoices();
  if (snapshot instanceof Promise) {
    return cachedVoiceCatalog;
  }
  cachedVoiceCatalog = snapshot;
  return snapshot;
}

export async function getVoiceCatalog(): Promise<readonly VoiceCatalogEntry[]> {
  const catalog = await activeProvider.listVoices();
  cachedVoiceCatalog = catalog;
  return catalog;
}

export function subscribeToModelProgress(
  listener: (percent: number) => void
): () => void {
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
): Promise<boolean> {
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

/**
 * Cache-first sentence synthesis: an IndexedDB hit replays instantly; a miss
 * synthesizes through the provider and persists for every revisit. In-flight
 * calls are deduplicated by key so the per-step playback, course-wide
 * background sweep and user seeking share one synthesis instead of racing.
 */
const inFlightUtterances = new Map<string, Promise<VoiceUtterance | null>>();

/* ---------------------- generation progress visibility ---------------------- */

let cacheWriteVersion = 0;
const cacheWriteListeners = new Set<() => void>();

/** Prefills persist dozens of lines in a row; notifying per write made the
 * player recount every sentence dozens of times a second. Notifications are
 * coalesced so listeners see the latest state at most a few times per second. */
const CACHE_WRITE_NOTIFY_MS = 150;
let cacheWriteNotifyTimer: ReturnType<typeof setTimeout> | null = null;

function bumpCacheWriteVersion(): void {
  cacheWriteVersion += 1;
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
export function subscribeToVoiceCacheWrites(listener: () => void): () => void {
  cacheWriteListeners.add(listener);
  return () => {
    cacheWriteListeners.delete(listener);
  };
}

export async function countCachedUtterances(
  texts: readonly string[],
  preferences: VoicePreferences
): Promise<number> {
  if (!preferences.enabled || texts.length === 0) {
    return 0;
  }
  try {
    const keys = await Promise.all(
      texts.map((text) => {
        const spokenText = toSpokenNarration(text);
        return spokenText === ""
          ? Promise.resolve(null)
          : utteranceCacheKey(activeProvider.providerId, spokenText, {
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
    // Count per line, not per unique key: the player's "N/M" denominator is
    // the transcript entry count, which may repeat a sentence.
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
): Promise<VoiceUtterance | null> {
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
    const message =
      error instanceof Error ? error.message : "speech synthesis failed";
    setStatus({ kind: "voice-failed", message });
    logger.warn("Voice synthesis failed:", message);
    return null;
  }
}

export function getOrSynthesizeUtterance(
  text: string,
  preferences: VoicePreferences,
  priority: VoiceRequestPriority = isForegroundNarrationActive()
    ? "foreground"
    : "background"
): Promise<VoiceUtterance | null> {
  if (!preferences.enabled) {
    return Promise.resolve(null);
  }
  // Markdown/operators are normalized BEFORE hashing: the cache key must
  // describe the text actually synthesized, and every caller (playback,
  // prefetch, cache probes) has to land on the same key.
  const spokenText = toSpokenNarration(text);
  if (spokenText === "") {
    return Promise.resolve(null);
  }
  const request = (async () => {
    const key = await utteranceCacheKey(activeProvider.providerId, spokenText, {
      speed: preferences.speed,
      voiceId: preferences.voiceId,
    });
    const pending = inFlightUtterances.get(key);
    if (pending !== undefined) {
      return pending;
    }
    const synthesis = (async () => {
      try {
        return await synthesizeUncached(key, spokenText, preferences, priority);
      } finally {
        inFlightUtterances.delete(key);
      }
    })();
    inFlightUtterances.set(key, synthesis);
    return synthesis;
  })();
  return request;
}
