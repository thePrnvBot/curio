/// <reference lib="webworker" />
import { env } from "@huggingface/transformers";
import { KokoroTTS } from "kokoro-js";
import type { GenerateOptions } from "kokoro-js";
import { z } from "zod";

import { inspectAudioSamples } from "./voice-audio-probe";
import type { VoiceGpuPreference } from "./voice-cache";
import { KOKORO_VOICE_CATALOG } from "./voice-catalog";
import { ModelLoadProgressTracker } from "./voice-model-progress";
import { narrationLog } from "./voice-playback";
import { VoiceTaskQueue } from "./voice-synthesis-queue";
import { encodeWavPcm16 } from "./voice-wav";
import type {
  VoiceWorkerRequest,
  VoiceWorkerResponse,
} from "./voice-worker-protocol";

const WEBGPU_MODEL_ID = "DevAmarnadhCG/Kokoro-82M-v1.0-ONNX-webgpu";
const WASM_MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";

interface EnginePlan {
  readonly device: "webgpu" | "wasm";
  readonly dtype: "fp32" | "q8";
}

function modelIdForPlan(plan: EnginePlan) {
  return plan.device === "webgpu" ? WEBGPU_MODEL_ID : WASM_MODEL_ID;
}

const ENGINE_PLAN: readonly EnginePlan[] = [
  { device: "webgpu", dtype: "fp32" },
  { device: "wasm", dtype: "q8" },
];

const rejectedPlanIndexes = new Set<number>();

const synthesisQueue = new VoiceTaskQueue();
const modelProgressTracker = new ModelLoadProgressTracker();

const WASM_THREAD_CAP = 4;

interface OnnxWasmEnvironment {
  numThreads?: number;
  proxy?: boolean;
  simd?: boolean | "fixed" | "relaxed";
}

function configureWasmBackend() {
  const onnxBackend = z
    .looseObject({ wasm: z.looseObject({}).optional() })
    .safeParse(env.backends.onnx);

  if (!onnxBackend.success || onnxBackend.data.wasm === undefined) {
    return;
  }

  const wasm: OnnxWasmEnvironment = onnxBackend.data.wasm;
  const isolated = crossOriginIsolated;

  const sharedMemoryAvailable = typeof SharedArrayBuffer !== "undefined";

  const cores =
    typeof navigator === "undefined" ? 1 : (navigator.hardwareConcurrency ?? 1);

  const threads =
    isolated && sharedMemoryAvailable
      ? Math.max(1, Math.min(WASM_THREAD_CAP, cores - 1))
      : 1;

  wasm.numThreads = threads;
  wasm.proxy = false;
  wasm.simd = true;
  narrationLog(
    "wasm backend:",
    `threads=${threads}`,
    `cores=${cores}`,
    `crossOriginIsolated=${isolated}`,
    `sharedArrayBuffer=${sharedMemoryAvailable}`
  );
}

configureWasmBackend();

interface LoadedEngine {
  readonly plan: EnginePlan;
  readonly tts: KokoroTTS;
}

let engineLoad: Promise<LoadedEngine> | null = null;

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

function isWebGpuAvailable() {
  try {
    return typeof navigator !== "undefined" && navigator.gpu !== undefined;
  } catch {
    return false;
  }
}

let gpuPreference: VoiceGpuPreference = "high-performance";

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

function bindAdapterToOnnxRuntime(adapter: GPUAdapter) {
  // SAFETY: the ONNX backend environment is a mutable configuration object exposed by transformers.js.
  const onnxBackend = env.backends.onnx as {
    webgpu?: { adapter?: GPUAdapter };
  };

  onnxBackend.webgpu = { ...onnxBackend.webgpu, adapter };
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

async function loadEnginePlan(plan: EnginePlan) {
  const modelId = modelIdForPlan(plan);
  narrationLog(`loading Kokoro model (${plan.device} ${plan.dtype})`, modelId);
  modelProgressTracker.reset();
  postModelProgress(0, true);

  if (plan.device === "webgpu") {
    const adapter = await requestSelectedAdapter();

    if (adapter === null) {
      throw new Error("No WebGPU adapter for the selected GPU preference");
    }

    bindAdapterToOnnxRuntime(adapter);
    logSelectedAdapter(adapter);
  }

  const loadStartedAt = performance.now();

  const pendingLoad = KokoroTTS.from_pretrained(modelId, {
    progress_callback: (progress: {
      file?: string;
      loaded?: number;
      progress?: number;
      status?: string;
      total?: number;
    }) => {
      const aggregated = modelProgressTracker.report(progress);

      if (aggregated !== null) {
        postModelProgress(aggregated);
      }
    },
    device: plan.device,
    dtype: plan.dtype,
  });

  const tts = await pendingLoad;
  narrationLog(
    "Kokoro model ready:",
    `${plan.device} ${plan.dtype}`,
    `${Math.round(performance.now() - loadStartedAt)}ms`
  );

  return tts;
}

async function loadFirstAvailableEngine() {
  let lastLoadFailure = new Error(
    "No usable Kokoro engine (all plans rejected)"
  );

  // oxlint-disable-next-line no-await-in-loop
  for (let planIndex = 0; planIndex < ENGINE_PLAN.length; planIndex += 1) {
    if (rejectedPlanIndexes.has(planIndex)) {
      continue;
    }

    const plan = ENGINE_PLAN[planIndex];

    if (plan === undefined) {
      continue;
    }

    if (
      plan.device === "webgpu" &&
      (gpuPreference === "wasm" || !isWebGpuAvailable())
    ) {
      rejectedPlanIndexes.add(planIndex);
      narrationLog(
        gpuPreference === "wasm"
          ? "CPU-only narration selected; skipping WebGPU"
          : "WebGPU unavailable in this worker; skipping to WASM"
      );
      continue;
    }

    try {
      // oxlint-disable-next-line no-await-in-loop -- plan attempts are inherently sequential (the fallback engine only downloads when needed)
      const tts = await loadEnginePlan(plan);
      postModelProgress(100, true);
      postMessage({ type: "model-ready" } satisfies VoiceWorkerResponse);

      return { plan: { ...plan }, tts };
    } catch (loadError: unknown) {
      rejectedPlanIndexes.add(planIndex);
      lastLoadFailure =
        loadError instanceof Error
          ? loadError
          : new Error("No usable Kokoro engine (all plans rejected)");
      narrationLog(
        `${plan.device} ${plan.dtype} engine failed:`,
        loadError instanceof Error ? loadError.message : String(loadError)
      );
    }
  }

  throw lastLoadFailure;
}

async function getEngine() {
  if (engineLoad === null) {
    const pendingLoad = loadFirstAvailableEngine();
    engineLoad = pendingLoad;
    void (async () => {
      try {
        await pendingLoad;
      } catch (error: unknown) {
        console.warn("Kokoro engine load failed", error);
        engineLoad = null;
      }
    })();
  }

  return await engineLoad;
}

function rejectCurrentEngine(loadedEngine: LoadedEngine) {
  const planIndex = ENGINE_PLAN.findIndex(
    (plan) =>
      plan.device === loadedEngine.plan.device &&
      plan.dtype === loadedEngine.plan.dtype
  );

  if (planIndex !== -1) {
    rejectedPlanIndexes.add(planIndex);
  }

  engineLoad = null;
}

const KOKORO_VOICE_IDS = new Set(
  KOKORO_VOICE_CATALOG.map((entry) => entry.voiceId)
);

const kokoroVoiceSchema = z.custom<NonNullable<GenerateOptions["voice"]>>(
  (value) => {
    const parsedVoiceId = z.string().safeParse(value);

    return parsedVoiceId.success && KOKORO_VOICE_IDS.has(parsedVoiceId.data);
  }
);

function resolveKokoroVoice(tts: KokoroTTS, requestedVoiceId: string) {
  if (!Object.hasOwn(tts.voices, requestedVoiceId)) {
    return "af_heart";
  }

  const parsedVoice = kokoroVoiceSchema.safeParse(requestedVoiceId);

  return parsedVoice.success ? parsedVoice.data : "af_heart";
}

async function synthesizeOnEngine(
  loadedEngine: LoadedEngine,
  request: VoiceWorkerRequest & { type: "synthesize" }
) {
  const audio = await loadedEngine.tts.generate(request.text, {
    speed: request.speed,
    voice: resolveKokoroVoice(loadedEngine.tts, request.voiceId),
  });

  return { audio: audio.audio, sampleRate: audio.sampling_rate };
}

async function disposeEngine(loadedEngine: LoadedEngine) {
  try {
    await loadedEngine.tts.model.dispose();
  } catch (disposeError: unknown) {
    narrationLog(
      "engine dispose failed:",
      disposeError instanceof Error
        ? disposeError.message
        : String(disposeError)
    );
  }
}

async function renderRequest(
  request: VoiceWorkerRequest & { type: "synthesize" }
) {
  let loadedEngine = await getEngine();
  let synthesis = await synthesizeOnEngine(loadedEngine, request);
  let probe = inspectAudioSamples(synthesis.audio);

  if (loadedEngine.plan.device === "webgpu" && !probe.looksLikeSpeech) {
    const failedStats = probe.stats;
    narrationLog(
      "WebGPU output failed the speech probe:",
      `min=${failedStats.min.toFixed(3)}`,
      `max=${failedStats.max.toFixed(3)}`,
      `rms=${failedStats.rms.toFixed(3)}`,
      "rebuilding on fallback engine"
    );
    rejectCurrentEngine(loadedEngine);
    await disposeEngine(loadedEngine);
    loadedEngine = await getEngine();
    synthesis = await synthesizeOnEngine(loadedEngine, request);
    probe = inspectAudioSamples(synthesis.audio);
  }

  return {
    ...synthesis,
    device: loadedEngine.plan.device,
    stats: probe.stats,
  };
}

async function handleSynthesisRequest(
  request: VoiceWorkerRequest & { type: "synthesize" }
) {
  try {
    const synthesisStartedAt = performance.now();
    const { audio, device, sampleRate, stats } = await renderRequest(request);

    const inferenceMs = Math.max(
      0,
      Math.round(performance.now() - synthesisStartedAt)
    );

    narrationLog(
      "worker synth:",
      device,
      `${inferenceMs}ms`,
      `${request.text.length} chars`,
      `${((request.text.length / Math.max(inferenceMs, 1)) * 1000).toFixed(1)} chars/s`,
      audio.constructor.name,
      `len=${audio.length}`,
      `min=${stats.min.toFixed(3)}`,
      `max=${stats.max.toFixed(3)}`,
      `rms=${stats.rms.toFixed(3)}`,
      `windowRms=${stats.quietestWindowRms.toFixed(
        3
      )}-${stats.loudestWindowRms.toFixed(3)}`
    );
    const wav = encodeWavPcm16(audio, sampleRate);

    const response: VoiceWorkerResponse = {
      durationMs: (audio.length / sampleRate) * 1000,
      id: request.id,
      ok: true,
      sampleRate,
      type: "synthesis",
      wav,
    };

    postMessage(response, [wav]);
  } catch (error: unknown) {
    const response: VoiceWorkerResponse = {
      id: request.id,
      message: error instanceof Error ? error.message : String(error),
      ok: false,
      type: "synthesis",
    };

    postMessage(response);
  }
}

// oxlint-disable-next-line unicorn/prefer-add-event-listener -- the worker owns exactly one message protocol; the on* handler states that single-subscriber intent
self.onmessage = (event: MessageEvent<VoiceWorkerRequest>) => {
  const request = event.data;

  if (request.type === "configure") {
    const { gpuPreference: nextGpuPreference } = request;
    gpuPreference = nextGpuPreference;

    return;
  }

  if (request.type === "warm") {
    void (async () => {
      try {
        if (rejectedPlanIndexes.size >= ENGINE_PLAN.length) {
          rejectedPlanIndexes.clear();
          engineLoad = null;
          narrationLog("retrying all Kokoro engine plans");
        }

        await getEngine();
      } catch (warmError: unknown) {
        const message =
          warmError instanceof Error ? warmError.message : String(warmError);

        narrationLog("warm-up failed:", message);
        postMessage({
          message,
          type: "warm-failed",
        } satisfies VoiceWorkerResponse);
      }
    })();

    return;
  }

  if (request.type !== "synthesize") {
    return;
  }

  synthesisQueue.enqueue(request.priority ?? "background", async () => {
    await handleSynthesisRequest(request);
  });
};
