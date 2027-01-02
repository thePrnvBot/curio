/// <reference lib="webworker" />
import {
  AutoTokenizer,
  env,
  StyleTextToSpeech2Model,
  Tensor,
} from "@huggingface/transformers";
import type {
  PreTrainedTokenizer,
  StyleTextToSpeech2Model as StyleTextToSpeech2ModelType,
} from "@huggingface/transformers";
import ortWasmModuleUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import { z } from "zod";

import { phonemizeKokoroText } from "./kokoro-phonemize";
import { loadKokoroVoiceData } from "./kokoro-voice-data";
import { inspectAudioSamples } from "./voice-audio-probe";
import type { VoiceGpuPreference } from "./voice-cache";
import { KOKORO_VOICE_CATALOG } from "./voice-catalog";
import type { VoiceEnginePlan } from "./voice-engine-plan";
import { ModelLoadProgressTracker } from "./voice-model-progress";
import type { ModelProgressEvent } from "./voice-model-progress";
import { narrationLog } from "./voice-playback";
import { VoiceTaskQueue } from "./voice-synthesis-queue";
import { encodeWavPcm16 } from "./voice-wav";
import type {
  VoiceWorkerFailureStage,
  VoiceWorkerRequest,
  VoiceWorkerResponse,
} from "./voice-worker-protocol";

const SAMPLE_RATE = 24_000;
const STYLE_DIM = 256;
const MAX_STYLE_TOKENS = 509;

const WARMUP_TEXT =
  "Narration is ready, and this short warm-up prepares the voice engine before the lesson begins.";

const WASM_THREAD_CAP = 4;

const KOKORO_LSTM_NODE_NAMES = [
  "/encoder/text_encoder/lstm/LSTM",
  "/encoder/predictor/text_encoder/lstms.0/LSTM",
  "/encoder/predictor/text_encoder/lstms.2/LSTM",
  "/encoder/predictor/text_encoder/lstms.4/LSTM",
  "/encoder/predictor/lstm/LSTM",
  "/encoder/shared/LSTM",
] as const;

const tensorSchema = z.custom<Tensor>((value) => value instanceof Tensor);
const tokenizerOutputSchema = z.object({ input_ids: tensorSchema });
const synthesisOutputSchema = z.object({ waveform: tensorSchema });

function configureOnnxRuntimePaths() {
  const { wasm } = env.backends.onnx;

  if (wasm === undefined) {
    return;
  }

  wasm.wasmPaths = {
    mjs: new URL(ortWasmModuleUrl, self.location.href).href,
    wasm: new URL(ortWasmUrl, self.location.href).href,
  };
}

function configureWasmBackend() {
  const liveWasm = env.backends.onnx.wasm;

  if (liveWasm === undefined) {
    return;
  }

  const isolated = crossOriginIsolated;
  const sharedMemoryAvailable = typeof SharedArrayBuffer !== "undefined";

  const cores =
    typeof navigator === "undefined" ? 1 : (navigator.hardwareConcurrency ?? 1);

  const threads =
    isolated && sharedMemoryAvailable
      ? Math.max(1, Math.min(WASM_THREAD_CAP, cores - 1))
      : 1;

  liveWasm.numThreads = threads;
  liveWasm.proxy = false;

  narrationLog(
    "wasm backend:",
    `threads=${threads}`,
    `cores=${cores}`,
    `crossOriginIsolated=${isolated}`,
    `sharedArrayBuffer=${sharedMemoryAvailable}`
  );
}

configureOnnxRuntimePaths();

configureWasmBackend();

interface LoadedEngine {
  readonly device?: GPUDevice;
  readonly model: StyleTextToSpeech2ModelType;
  readonly plan: VoiceEnginePlan;
  readonly tokenizer: PreTrainedTokenizer;
}

const synthesisQueue = new VoiceTaskQueue();
const modelProgressTracker = new ModelLoadProgressTracker();

let configuredPlan: VoiceEnginePlan | null = null;
let gpuPreference: VoiceGpuPreference = "high-performance";
let readyEngine: LoadedEngine | null = null;
let warmupPromise: Promise<LoadedEngine> | null = null;
let engineFailureReported = false;

let progressPercent = -1;

function postModelProgress(percent: number, force = false) {
  const rounded = Math.max(0, Math.min(100, Math.round(percent)));

  if (!force && rounded === progressPercent) {
    return;
  }

  progressPercent = rounded;
  postMessage({
    percent: rounded,
    type: "model-progress",
  } satisfies VoiceWorkerResponse);
}

function reportEngineFailure(stage: VoiceWorkerFailureStage, message: string) {
  if (engineFailureReported) {
    return;
  }

  engineFailureReported = true;
  readyEngine = null;
  warmupPromise = null;
  narrationLog(`Kokoro engine failed (${stage}):`, message);
  postMessage({
    message,
    stage,
    type: "engine-failed",
  } satisfies VoiceWorkerResponse);
}

function isWebGpuAvailable() {
  try {
    return typeof navigator !== "undefined" && navigator.gpu !== undefined;
  } catch {
    return false;
  }
}

interface AdapterInfoLike {
  readonly architecture?: string;
  readonly description?: string;
  readonly device?: string;
  readonly vendor?: string;
}

async function requestSelectedAdapter() {
  const gpu = typeof navigator === "undefined" ? undefined : navigator.gpu;

  if (gpu === undefined) {
    return null;
  }

  const options =
    gpuPreference === "auto" || gpuPreference === "wasm"
      ? undefined
      : ({ powerPreference: gpuPreference } as const);

  return await gpu.requestAdapter(options);
}

function logSelectedAdapter(adapter: GPUAdapter) {
  const adapterWithInfo: GPUAdapter & { readonly info?: AdapterInfoLike } =
    adapter;

  const { info } = adapterWithInfo;

  narrationLog(
    "WebGPU adapter:",
    info?.description ?? "",
    info?.vendor ?? "unknown vendor",
    info?.architecture ?? "",
    info?.device ?? ""
  );
}

async function createWebGpuDevice() {
  const adapter = await requestSelectedAdapter();

  if (adapter === null) {
    throw new Error("No WebGPU adapter for the selected GPU preference");
  }

  logSelectedAdapter(adapter);

  return await adapter.requestDevice();
}

function reportModelProgress(progress: ModelProgressEvent) {
  const aggregated = modelProgressTracker.report(progress);

  if (aggregated !== null) {
    postModelProgress(aggregated);
  }
}

async function loadEngine(plan: VoiceEnginePlan) {
  narrationLog(
    `loading Kokoro model (${plan.device} ${plan.dtype})`,
    plan.modelId,
    `@${plan.revision.slice(0, 8)}`
  );
  modelProgressTracker.reset();
  postModelProgress(0, true);

  let device: GPUDevice | undefined;

  if (plan.device === "webgpu") {
    if (!isWebGpuAvailable()) {
      throw new Error("WebGPU is unavailable in this worker");
    }

    device = await createWebGpuDevice();
  }

  const loadStartedAt = performance.now();

  const sessionOptions =
    device === undefined
      ? undefined
      : {
          executionProviders: [
            {
              device,
              forceCpuNodeNames: [...KOKORO_LSTM_NODE_NAMES],
              name: "webgpu" as const,
            },
          ],
        };

  const modelOptions = {
    device: plan.device,
    dtype: plan.dtype,
    progress_callback: reportModelProgress,
    revision: plan.revision,
  };

  const [model, tokenizer] = await Promise.all([
    StyleTextToSpeech2Model.from_pretrained(
      plan.modelId,
      sessionOptions === undefined
        ? modelOptions
        : { ...modelOptions, session_options: sessionOptions }
    ),
    AutoTokenizer.from_pretrained(plan.modelId, {
      progress_callback: reportModelProgress,
      revision: plan.revision,
    }),
  ]);

  const styleModelSchema = z.custom<StyleTextToSpeech2ModelType>(
    (value) => value instanceof StyleTextToSpeech2Model
  );

  const styleModel = styleModelSchema.parse(model);

  narrationLog(
    "Kokoro model loaded:",
    `${plan.device} ${plan.dtype}`,
    `${Math.round(performance.now() - loadStartedAt)}ms`
  );

  const loadedEngine: LoadedEngine =
    device === undefined
      ? { model: styleModel, plan, tokenizer }
      : { device, model: styleModel, plan, tokenizer };

  return loadedEngine;
}

function attachDeviceLossWatch(device: GPUDevice) {
  void (async () => {
    const info = await device.lost;
    const detail = info.message || info.reason || "unknown reason";
    reportEngineFailure("device-lost", `WebGPU device lost: ${detail}`);
  })();

  device.addEventListener("uncapturederror", (event) => {
    narrationLog("WebGPU uncaptured error:", event.error.message);
  });
}

const SUPPORTED_KOKORO_VOICES = new Map<string, "a" | "b">();

for (const { languageCode, voiceId } of KOKORO_VOICE_CATALOG) {
  if (languageCode === "en-us" || languageCode === "en-gb") {
    SUPPORTED_KOKORO_VOICES.set(voiceId, languageCode === "en-gb" ? "b" : "a");
  }
}

function resolveKokoroVoice(requestedVoiceId: string) {
  const language = SUPPORTED_KOKORO_VOICES.get(requestedVoiceId);

  if (language === undefined) {
    return { language: "a" as const, voiceId: "af_heart" };
  }

  return { language, voiceId: requestedVoiceId };
}

interface SynthesisInput {
  readonly speed: number;
  readonly text: string;
  readonly voiceId: string;
}

async function synthesizeOnEngine(
  loadedEngine: LoadedEngine,
  input: SynthesisInput
) {
  const voice = resolveKokoroVoice(input.voiceId);
  const phonemes = await phonemizeKokoroText(input.text, voice.language);

  const tokenized: unknown = loadedEngine.tokenizer(phonemes, {
    truncation: true,
  });

  const { input_ids } = tokenizerOutputSchema.parse(tokenized);

  const numTokens = Math.min(
    Math.max((input_ids.dims.at(-1) ?? 2) - 2, 0),
    MAX_STYLE_TOKENS
  );

  const voiceData = await loadKokoroVoiceData(voice.voiceId);
  const offset = numTokens * STYLE_DIM;
  const styleData = voiceData.slice(offset, offset + STYLE_DIM);

  if (styleData.length !== STYLE_DIM) {
    throw new Error(
      `Kokoro voice ${voice.voiceId} has insufficient style data`
    );
  }

  const rawOutput: unknown = await loadedEngine.model({
    input_ids,
    speed: new Tensor("float32", [input.speed], [1]),
    style: new Tensor("float32", styleData, [1, STYLE_DIM]),
  });

  const { waveform } = synthesisOutputSchema.parse(rawOutput);
  const waveformData = waveform.data;

  if (!(waveformData instanceof Float32Array)) {
    throw new TypeError("Kokoro returned unsupported waveform data");
  }

  return { audio: waveformData, sampleRate: SAMPLE_RATE };
}

function formatProbeStats(
  stats: ReturnType<typeof inspectAudioSamples>["stats"]
) {
  return `min=${stats.min.toFixed(3)} max=${stats.max.toFixed(3)} rms=${stats.rms.toFixed(3)} tail=${stats.tailRms.toFixed(3)}`;
}

async function initializeAndWarm(voiceId: string, speed: number) {
  const plan = configuredPlan;

  if (plan === null) {
    const error = new Error("Voice worker is not configured");
    reportEngineFailure("load", error.message);
    throw error;
  }

  if (engineFailureReported) {
    throw new Error("Kokoro engine is unavailable");
  }

  let phase: "load" | "warmup" = "load";

  try {
    const loadedEngine = await loadEngine(plan);
    phase = "warmup";

    if (loadedEngine.device !== undefined) {
      attachDeviceLossWatch(loadedEngine.device);
    }

    const warmupStartedAt = performance.now();

    const synthesis = await synthesizeOnEngine(loadedEngine, {
      speed,
      text: WARMUP_TEXT,
      voiceId,
    });

    const probe = inspectAudioSamples(synthesis.audio);

    narrationLog(
      "Kokoro warmup:",
      `${Math.round(performance.now() - warmupStartedAt)}ms`,
      formatProbeStats(probe.stats)
    );

    if (!probe.looksLikeSpeech) {
      throw new Error(
        `Warmup audio failed validation (${formatProbeStats(probe.stats)})`
      );
    }

    if (engineFailureReported) {
      throw new Error("Kokoro engine failed during warmup");
    }

    postModelProgress(100, true);
    readyEngine = loadedEngine;
    postMessage({
      engine: { device: plan.device, dtype: plan.dtype },
      type: "model-ready",
    } satisfies VoiceWorkerResponse);

    return loadedEngine;
  } catch (error: unknown) {
    const failure = error instanceof Error ? error : new Error(String(error));

    if (!engineFailureReported) {
      reportEngineFailure(phase, failure.message);
    }

    throw failure;
  }
}

async function getReadyEngine(voiceId: string, speed: number) {
  if (readyEngine !== null) {
    return readyEngine;
  }

  if (warmupPromise !== null) {
    return await warmupPromise;
  }

  if (engineFailureReported) {
    throw new Error("Kokoro engine is unavailable");
  }

  if (configuredPlan === null) {
    const error = new Error("Voice worker is not configured");
    reportEngineFailure("load", error.message);

    throw error;
  }

  const pending = initializeAndWarm(voiceId, speed);
  warmupPromise = pending;
  void (async () => {
    try {
      await pending;
    } catch {
      if (warmupPromise === pending) {
        warmupPromise = null;
      }
    }
  })();

  return await pending;
}

async function handleSynthesisRequest(
  request: VoiceWorkerRequest & { type: "synthesize" }
) {
  let loadedEngine: LoadedEngine;

  try {
    // oxlint-disable-next-line no-await-in-loop -- each request resolves one engine instance
    loadedEngine = await getReadyEngine(request.voiceId, request.speed);
  } catch (engineError: unknown) {
    narrationLog(
      "worker synthesis skipped; engine unavailable:",
      engineError instanceof Error ? engineError.message : String(engineError)
    );

    return;
  }

  if (engineFailureReported) {
    return;
  }

  const synthesisStartedAt = performance.now();
  let synthesis: Awaited<ReturnType<typeof synthesizeOnEngine>>;

  try {
    synthesis = await synthesizeOnEngine(loadedEngine, request);
  } catch (error: unknown) {
    reportEngineFailure(
      "runtime",
      error instanceof Error ? error.message : String(error)
    );

    return;
  }

  const probe = inspectAudioSamples(synthesis.audio);

  if (!probe.looksLikeSpeech) {
    reportEngineFailure(
      "runtime",
      `Audio failed validation (${formatProbeStats(probe.stats)})`
    );

    return;
  }

  if (engineFailureReported) {
    return;
  }

  const { audio, sampleRate } = synthesis;
  const { stats } = probe;

  const inferenceMs = Math.max(
    0,
    Math.round(performance.now() - synthesisStartedAt)
  );

  narrationLog(
    "worker synth:",
    loadedEngine.plan.device,
    `${inferenceMs}ms`,
    `${request.text.length} chars`,
    `${((request.text.length / Math.max(inferenceMs, 1)) * 1000).toFixed(1)} chars/s`,
    audio.constructor.name,
    `len=${audio.length}`,
    `min=${stats.min.toFixed(3)}`,
    `max=${stats.max.toFixed(3)}`,
    `rms=${stats.rms.toFixed(3)}`,
    `tailRms=${stats.tailRms.toFixed(3)}`,
    `windowRms=${stats.quietestWindowRms.toFixed(
      3
    )}-${stats.loudestWindowRms.toFixed(3)}`
  );
  let wav: ArrayBuffer;

  try {
    wav = encodeWavPcm16(audio, sampleRate);
  } catch (error: unknown) {
    postMessage({
      id: request.id,
      message: error instanceof Error ? error.message : String(error),
      ok: false,
      type: "synthesis",
    } satisfies VoiceWorkerResponse);

    return;
  }

  const response: VoiceWorkerResponse = {
    durationMs: (audio.length / sampleRate) * 1000,
    id: request.id,
    ok: true,
    sampleRate,
    type: "synthesis",
    wav,
  };

  postMessage(response, [wav]);
}

// oxlint-disable-next-line unicorn/prefer-add-event-listener -- the worker owns exactly one message protocol; the on* handler states that single-subscriber intent
self.onmessage = (event: MessageEvent<VoiceWorkerRequest>) => {
  const { data: request } = event;

  if (request.type === "configure") {
    if (configuredPlan !== null) {
      narrationLog("ignoring duplicate worker configure message");

      return;
    }

    const { gpuPreference: nextGpuPreference, plan } = request;

    configuredPlan = plan;
    gpuPreference = nextGpuPreference;

    return;
  }

  if (request.type === "warm") {
    void (async () => {
      try {
        await getReadyEngine(request.voiceId, request.speed);
      } catch (warmError) {
        narrationLog(
          "warm-up failed:",
          warmError instanceof Error ? warmError.message : String(warmError)
        );
      }
    })();

    return;
  }

  if (request.type !== "synthesize") {
    return;
  }

  synthesisQueue.enqueue(async () => {
    await handleSynthesisRequest(request);
  });
};
