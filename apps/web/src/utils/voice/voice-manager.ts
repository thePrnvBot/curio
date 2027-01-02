import { Data, Effect } from "effect";

import { logger } from "../logger";
import { hasVoiceDownloadConsent } from "../voice-download-consent";
import { toSpokenNarration } from "./narration-text";
import type { VoiceGpuPreference, VoicePreferences } from "./voice-cache";
import {
  readCachedUtterance,
  readCachedUtteranceKeys,
  readVoicePreferences,
  utteranceCacheKey,
  writeCachedUtterance,
} from "./voice-cache";
import { KOKORO_VOICE_CATALOG } from "./voice-catalog";
import { VoiceEngineFailureError } from "./voice-engine-failure";
import {
  enginePlanKey,
  selectEnginePlansForAttempt,
  VOICE_ENGINE_PLANS,
} from "./voice-engine-plan";
import type { VoiceEnginePlan } from "./voice-engine-plan";
import { narrationLog } from "./voice-playback";
import type {
  VoiceCatalogEntry,
  VoiceWorkerFailureStage,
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

const WARM_IDLE_TIMEOUT_MS = 120_000;
const WEBGPU_SYNTHESIS_TIMEOUT_BASE_MS = 20_000;
const WEBGPU_SYNTHESIS_TIMEOUT_PER_CHAR_MS = 120;
const WASM_SYNTHESIS_TIMEOUT_BASE_MS = 45_000;
const WASM_SYNTHESIS_TIMEOUT_PER_CHAR_MS = 200;

let workerInstance: Worker | null = null;
let workerPlan: VoiceEnginePlan | null = null;
let workerIsReady = false;
let workerStartPromise: Promise<Worker> | null = null;
let workerLifecycle = 0;
let nextRequestId = 1;
let cancelWarmWait: ((failure: Error) => void) | null = null;

const rejectedEnginePlans = new Set<string>();

interface PendingWorkerRequest {
  readonly reject: (error: Error) => void;
  readonly resolve: (response: VoiceWorkerResponse) => void;
  readonly timeoutId: ReturnType<typeof setTimeout>;
  readonly worker: Worker;
}

const pendingRequests = new Map<number, PendingWorkerRequest>();

const intentionallyStoppedFailures = new WeakSet<VoiceSynthesisFailedError>();

function createStoppedFailure(reason: string) {
  const failure = new VoiceSynthesisFailedError({
    message: `voice worker stopped: ${reason}`,
  });

  intentionallyStoppedFailures.add(failure);

  return failure;
}

function rejectPendingRequests(failure: Error) {
  const pending = [...pendingRequests.values()];
  pendingRequests.clear();

  for (const request of pending) {
    clearTimeout(request.timeoutId);
    request.reject(failure);
  }
}

function handleSynthesisResponse(
  response: VoiceWorkerResponse & { type: "synthesis" }
) {
  const pendingRequest = pendingRequests.get(response.id);

  if (pendingRequest === undefined) {
    return;
  }

  pendingRequests.delete(response.id);
  clearTimeout(pendingRequest.timeoutId);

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

function handleRuntimeEngineFailure(
  worker: Worker,
  failure: VoiceEngineFailureError
) {
  if (worker !== workerInstance) {
    return;
  }

  const failedPlan = workerPlan;

  if (failedPlan !== null) {
    rejectedEnginePlans.add(enginePlanKey(failedPlan));
  }

  const hadPendingRequests = pendingRequests.size > 0;

  narrationLog(
    `Kokoro ${failedPlan?.device ?? "engine"} failed (${failure.stage}):`,
    failure.message,
    "-> rebuilding with the next engine plan"
  );

  workerInstance = null;
  workerPlan = null;
  workerIsReady = false;
  workerStartPromise = null;
  cancelWarmWait?.(failure);
  cancelWarmWait = null;

  try {
    worker.terminate();
  } catch (error: unknown) {
    console.warn("Failed to terminate failed voice worker", error);
  }

  rejectPendingRequests(failure);
  setModelDownloadState({ kind: "idle" });

  if (!hadPendingRequests) {
    setStatus({ kind: "voice-failed", message: failure.message });
  }
}

async function bootWorker(
  plan: VoiceEnginePlan,
  preference: VoiceGpuPreference
) {
  // oxlint-disable-next-line promise/avoid-new -- Worker startup is event-driven; one promise bridges boot completion
  return await new Promise<Worker>((resolve, reject) => {
    const worker = new Worker(
      new URL("kokoro-voice.worker.ts", import.meta.url),
      { type: "module" }
    );

    let settled = false;
    let ready = false;
    let warmTimer: ReturnType<typeof setTimeout> | undefined;
    let cancel: ((failure: Error) => void) | null = null;

    const clearWarmTimer = () => {
      if (warmTimer !== undefined) {
        clearTimeout(warmTimer);
        warmTimer = undefined;
      }
    };

    const settleBoot = (failure: Error | null) => {
      if (settled) {
        return;
      }

      settled = true;
      clearWarmTimer();

      if (cancelWarmWait === cancel) {
        cancelWarmWait = null;
      }

      if (failure === null) {
        resolve(worker);
      } else {
        reject(failure);
      }
    };

    cancel = (failure: Error) => {
      settleBoot(failure);
    };

    cancelWarmWait = cancel;

    const handleWarmFailure = (
      stage: VoiceWorkerFailureStage,
      message: string
    ) => {
      const failure = new VoiceEngineFailureError(stage, message);

      if (ready) {
        handleRuntimeEngineFailure(worker, failure);
      } else {
        settleBoot(failure);
      }
    };

    const armWarmTimer = () => {
      clearWarmTimer();
      warmTimer = setTimeout(() => {
        handleWarmFailure(
          "timeout",
          `Kokoro engine did not respond for ${Math.round(WARM_IDLE_TIMEOUT_MS / 1000)}s`
        );
      }, WARM_IDLE_TIMEOUT_MS);
    };

    worker.addEventListener(
      "message",
      (event: MessageEvent<VoiceWorkerResponse>) => {
        if (workerInstance !== worker) {
          return;
        }

        const response = event.data;

        if (response.type === "synthesis") {
          handleSynthesisResponse(response);

          return;
        }

        if (response.type === "model-progress") {
          setModelDownloadState({ kind: "loading", percent: response.percent });
          setStatus({ kind: "loading-model", percent: response.percent });
          armWarmTimer();

          return;
        }

        if (response.type === "model-ready") {
          ready = true;
          workerIsReady = true;
          setModelDownloadState({ kind: "ready" });

          if (currentStatus.kind === "loading-model") {
            setStatus({ kind: "idle" });
          }

          narrationLog(
            "Kokoro engine ready:",
            response.engine.device,
            response.engine.dtype,
            plan.modelId
          );
          settleBoot(null);

          return;
        }

        if (response.type === "engine-failed") {
          handleWarmFailure(response.stage, response.message);
        }
      }
    );
    worker.addEventListener("error", (errorEvent: ErrorEvent) => {
      if (workerInstance !== worker) {
        return;
      }

      handleWarmFailure(
        "runtime",
        errorEvent.message || "voice worker crashed"
      );
    });

    workerInstance = worker;
    workerPlan = plan;
    workerIsReady = false;

    const preferences = readVoicePreferences();

    const configureRequest: VoiceWorkerRequest = {
      gpuPreference: preference,
      plan,
      type: "configure",
    };

    const warmRequest: VoiceWorkerRequest = {
      speed: preferences.speed,
      type: "warm",
      voiceId: preferences.voiceId,
    };

    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    worker.postMessage(configureRequest);
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    worker.postMessage(warmRequest);
    armWarmTimer();
  });
}

async function startEngineWithFallback(allowRetryRejected: boolean) {
  const generation = workerLifecycle;
  const preference = readVoicePreferences().gpuPreference;

  const candidates = selectEnginePlansForAttempt({
    allowRetryRejected,
    gpuPreference: preference,
    rejectedPlans: rejectedEnginePlans,
  });

  let lastFailure: VoiceEngineFailureError | null = null;

  for (const plan of candidates) {
    if (workerLifecycle !== generation) {
      throw createStoppedFailure("engine start cancelled");
    }

    setModelDownloadState({ kind: "loading", percent: 0 });
    setStatus({ kind: "loading-model", percent: 0 });

    try {
      // oxlint-disable-next-line no-await-in-loop -- engine plans are attempted sequentially
      const worker = await bootWorker(plan, preference);

      if (workerLifecycle !== generation) {
        throw createStoppedFailure("engine start cancelled");
      }

      return worker;
    } catch (error: unknown) {
      if (workerLifecycle !== generation) {
        throw createStoppedFailure("engine start cancelled");
      }

      if (
        error instanceof VoiceSynthesisFailedError &&
        intentionallyStoppedFailures.has(error)
      ) {
        throw error;
      }

      const failure =
        error instanceof VoiceEngineFailureError
          ? error
          : new VoiceEngineFailureError(
              "load",
              error instanceof Error ? error.message : String(error)
            );

      lastFailure = failure;
      rejectedEnginePlans.add(enginePlanKey(plan));
      narrationLog(
        `${plan.device} ${plan.dtype} engine failed (${failure.stage}):`,
        failure.message
      );

      if (workerInstance !== null && workerPlan === plan) {
        const failedWorker = workerInstance;

        workerInstance = null;
        workerPlan = null;
        workerIsReady = false;
        cancelWarmWait?.(failure);
        cancelWarmWait = null;

        try {
          failedWorker.terminate();
        } catch (terminateError: unknown) {
          console.warn(
            "Failed to terminate rejected voice worker",
            terminateError
          );
        }

        rejectPendingRequests(failure);
      }
    }
  }

  if (workerLifecycle !== generation) {
    throw createStoppedFailure("engine start cancelled");
  }

  const message =
    lastFailure?.message ??
    "No usable Kokoro engine for the selected GPU preference";

  setModelDownloadState({ kind: "idle" });
  setStatus({ kind: "voice-failed", message });

  throw new VoiceSynthesisFailedError({ message });
}

async function ensureReadyWorker({
  allowRetryRejected = false,
}: {
  readonly allowRetryRejected?: boolean;
} = {}) {
  if (workerInstance !== null && workerIsReady) {
    return workerInstance;
  }

  if (workerStartPromise !== null) {
    return await workerStartPromise;
  }

  const pending = startEngineWithFallback(allowRetryRejected);
  workerStartPromise = pending;

  void (async () => {
    try {
      await pending;
    } catch {
      if (workerStartPromise === pending) {
        workerStartPromise = null;
      }
    }

    if (workerStartPromise === pending) {
      workerStartPromise = null;
    }
  })();

  return await pending;
}

function terminateWorker(reason: string) {
  workerLifecycle += 1;

  const worker = workerInstance;
  workerInstance = null;
  workerPlan = null;
  workerIsReady = false;
  workerStartPromise = null;

  const stoppedFailure = createStoppedFailure(reason);
  cancelWarmWait?.(stoppedFailure);
  cancelWarmWait = null;

  if (worker !== null) {
    try {
      worker.terminate();
    } catch (error: unknown) {
      console.warn("Failed to terminate voice worker", error);
    }
  }

  rejectPendingRequests(stoppedFailure);
  setModelDownloadState({ kind: "idle" });
  setStatus({ kind: "idle" });
}

/** Starts loading and warming the selected engine plan. Called when a lesson
 * opens or the learner accepts the download disclosure, never on app load. */
export function warmVoiceWorker() {
  if (!hasVoiceDownloadConsent()) {
    narrationLog("warm skipped: voice download consent not granted");

    return;
  }

  try {
    if (workerInstance !== null && workerIsReady) {
      return;
    }

    if (modelDownloadState.kind === "idle") {
      setModelDownloadState({ kind: "loading", percent: 0 });
      setStatus({ kind: "loading-model", percent: 0 });
    }

    void (async () => {
      try {
        await ensureReadyWorker({ allowRetryRejected: true });
      } catch (error) {
        narrationLog(
          "warm-up failed:",
          error instanceof Error ? error.message : String(error)
        );
      }
    })();
  } catch (error: unknown) {
    setModelDownloadState({ kind: "idle" });
    setStatus({
      kind: "voice-failed",
      message: toVoiceSynthesisError(error, "voice worker failed").message,
    });
  }
}

/** The GPU setting is applied when a worker boots, so changing it needs a
 * fresh worker (model files stay cached by the browser). */
export function restartVoiceWorker(reason = "gpu preference changed") {
  rejectedEnginePlans.clear();
  terminateWorker(reason);
}

/** Used when the app shell unmounts so background synthesis does not keep
 * running. */
export function stopVoiceWorker(reason = "app closed") {
  rejectedEnginePlans.clear();
  terminateWorker(reason);
}

interface SynthesisRequestInput {
  readonly speed: number;
  readonly text: string;
  readonly voiceId: string;
}

async function postSynthesisToWorker(
  worker: Worker,
  input: SynthesisRequestInput
) {
  // oxlint-disable-next-line promise/avoid-new -- worker replies are matched to requests by message id
  return await new Promise<VoiceWorkerResponse>((resolve, reject) => {
    if (worker !== workerInstance || !workerIsReady) {
      reject(
        new VoiceEngineFailureError("runtime", "Kokoro engine is not ready")
      );

      return;
    }

    const id = nextRequestId;
    nextRequestId += 1;

    const timeoutMs =
      workerPlan?.device === "webgpu"
        ? WEBGPU_SYNTHESIS_TIMEOUT_BASE_MS +
          input.text.length * WEBGPU_SYNTHESIS_TIMEOUT_PER_CHAR_MS
        : WASM_SYNTHESIS_TIMEOUT_BASE_MS +
          input.text.length * WASM_SYNTHESIS_TIMEOUT_PER_CHAR_MS;

    const timeoutId = setTimeout(() => {
      if (worker !== workerInstance) {
        return;
      }

      handleRuntimeEngineFailure(
        worker,
        new VoiceEngineFailureError(
          "timeout",
          `Kokoro synthesis timed out after ${Math.round(timeoutMs / 1000)}s`
        )
      );
    }, timeoutMs);

    pendingRequests.set(id, { reject, resolve, timeoutId, worker });

    const request: VoiceWorkerRequest = {
      id,
      speed: input.speed,
      text: input.text,
      type: "synthesize",
      voiceId: input.voiceId,
    };

    try {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin
      worker.postMessage(request);
    } catch (error: unknown) {
      pendingRequests.delete(id);
      clearTimeout(timeoutId);
      reject(
        new VoiceEngineFailureError(
          "runtime",
          error instanceof Error ? error.message : "worker post failed"
        )
      );
    }
  });
}

async function synthesizeWithFallback(input: SynthesisRequestInput) {
  let lastFailure: VoiceEngineFailureError | null = null;
  const maxAttempts = VOICE_ENGINE_PLANS.length;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- fallback attempts are sequential
      const worker = await ensureReadyWorker({
        allowRetryRejected: attempt === 0,
      });

      // oxlint-disable-next-line no-await-in-loop -- the retry runs on a fresh worker
      return await postSynthesisToWorker(worker, input);
    } catch (error: unknown) {
      if (error instanceof VoiceEngineFailureError) {
        lastFailure = error;
        narrationLog("retrying narration after engine failure:", error.message);
        continue;
      }

      throw error;
    }
  }

  throw new VoiceSynthesisFailedError({
    message: lastFailure?.message ?? "Kokoro engine failed",
  });
}

export const KOKORO_WEB_PROVIDER_ID = "kokoro-web-v4";

export const kokoroWebVoiceProvider: VoiceProvider = {
  listVoices() {
    return KOKORO_VOICE_CATALOG;
  },

  providerId: KOKORO_WEB_PROVIDER_ID,

  synthesize: (text, preferences) =>
    Effect.tryPromise({
      catch: (error) => toVoiceSynthesisError(error, "speech synthesis failed"),
      try: async () => {
        const response = await synthesizeWithFallback({
          speed: preferences.speed,
          text,
          voiceId: preferences.voiceId,
        });

        if (response.type !== "synthesis" || !response.ok) {
          throw new VoiceSynthesisFailedError({
            message:
              response.type === "synthesis"
                ? response.message
                : "synthesis returned no audio",
          });
        }

        return {
          providerId: KOKORO_WEB_PROVIDER_ID,
          wav: response.wav,
          durationMs: response.durationMs,
          sampleRate: response.sampleRate,
        };
      },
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

/** Fires on every fresh utterance persisted, so UI can show how many voice
 * lines exist. */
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
  preferences: VoicePreferences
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
  preferences: VoicePreferences
) {
  if (!preferences.enabled || !hasVoiceDownloadConsent()) {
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
        return await synthesizeUncached(key, spokenText, preferences);
      } finally {
        inFlightUtterances.delete(key);
      }
    })();

    inFlightUtterances.set(key, synthesis);

    return await synthesis;
  })();

  return await request;
}
