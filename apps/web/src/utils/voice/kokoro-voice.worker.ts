/// <reference lib="webworker" />
import { env } from "@huggingface/transformers";
import { KokoroTTS } from "kokoro-js";
import type { GenerateOptions } from "kokoro-js";

import { audioLooksLikeSpeech, probeAudioSamples } from "./voice-audio-probe";
import type { VoiceGpuPreference } from "./voice-cache";
import { narrationLog } from "./voice-playback";
import type {
  VoiceWorkerRequest,
  VoiceWorkerResponse,
} from "./voice-worker-protocol";

/**
 * Kokoro-82M narration synth, loaded lazily inside a worker so the model
 * download and inference never block the UI thread. Each sentence is rendered
 * to 16-bit PCM WAV on demand; results are postMessage'd back with the
 * request id.
 *
 * Device policy: WebGPU first (patched model, explicit adapter), WASM always
 * works. The first synthesis off WebGPU still goes through a speech probe;
 * any load failure or garbled output blacklists WebGPU for the session and
 * rebuilds on WASM q8, re-rendering that sentence before it reaches the player.
 */

/**
 * ORT's WebGPU `ConvTranspose` mis-renders the vocoder upsampling layer
 * (`generator/ups.1`), which turns every sample into garbage (peaks ~3e5+
 * instead of ~0.6) on affected GPUs. This Apache-2.0 model is the official
 * Kokoro fp32 graph with those ConvTranspose nodes rewritten to an equivalent
 * zero-insertion upsample + Conv, which produces clean audio on WebGPU.
 * WASM keeps using the official model.
 */
const WEBGPU_MODEL_ID = "DevAmarnadhCG/Kokoro-82M-v1.0-ONNX-webgpu";
const WASM_MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";

interface EnginePlan {
  readonly device: "webgpu" | "wasm";
  readonly dtype: "fp32" | "q8";
}

function modelIdForPlan(plan: EnginePlan): string {
  return plan.device === "webgpu" ? WEBGPU_MODEL_ID : WASM_MODEL_ID;
}

/**
 * WebGPU fp32 first (kokoro-js's documented GPU pairing); WebGPU fp16 causes
 * float overflow in kokoro's graph, so it stays off the candidate list.
 * WASM q8 is the known-clean floor for every browser.
 */
const ENGINE_PLAN: readonly EnginePlan[] = [
  { device: "webgpu", dtype: "fp32" },
  { device: "wasm", dtype: "q8" },
];

/** Maximum positive amplitude a signed 16-bit PCM sample can carry. */
const PCM16_MAX_AMPLITUDE = 32_767;

/** Per-session blacklist of plan indexes; a bad WebGPU runtime only costs one download. */
const rejectedPlanIndexes = new Set<number>();

/* ------------------------------- wasm setup ------------------------------- */

/** WASM inference scales with threads, but only a few help on these small
 * graphs; more than 4 mostly adds scheduling overhead. */
const WASM_THREAD_CAP = 4;

interface OnnxWasmEnvironment {
  numThreads?: number;
  proxy?: boolean;
  simd?: boolean | "fixed" | "relaxed";
}

/**
 * Configure ONNX Runtime's WASM backend before any session is created.
 *
 * Multi-threaded WASM needs `SharedArrayBuffer`, which the browser only
 * exposes when the page is cross-origin isolated (COOP + COEP). Without those
 * headers ORT silently runs single-threaded, so the thread count is clamped
 * here rather than left to fail. Start the dev server with
 * `CURIO_CROSS_ORIGIN_ISOLATION=1` to opt in locally, and send the same two
 * headers in production.
 */
function configureWasmBackend(): void {
  const onnxBackend = env.backends.onnx as unknown as
    | { wasm?: OnnxWasmEnvironment }
    | undefined;
  const wasm = onnxBackend?.wasm;
  if (wasm === undefined) {
    return;
  }
  const isolated =
    typeof crossOriginIsolated === "boolean" && crossOriginIsolated;
  const cores =
    typeof navigator === "undefined" ? 1 : (navigator.hardwareConcurrency ?? 1);
  const threads = isolated
    ? Math.max(1, Math.min(WASM_THREAD_CAP, cores - 1))
    : 1;
  wasm.numThreads = threads;
  // The engine already runs inside this worker; an extra ORT proxy worker
  // would only add a message hop per inference.
  wasm.proxy = false;
  wasm.simd = true;
  narrationLog(
    "wasm backend:",
    `threads=${threads}`,
    `cores=${cores}`,
    `crossOriginIsolated=${isolated}`
  );
}

configureWasmBackend();

/* -------------------------------- engine --------------------------------- */

interface LoadedEngine {
  readonly plan: EnginePlan;
  readonly tts: KokoroTTS;
}

let engineLoad: Promise<LoadedEngine> | null = null;

/* ------------------------------- model router ------------------------------- */

let progressPercent = -1;

function postModelProgress(percent: number): void {
  const rounded = Math.round(percent);
  if (rounded === progressPercent) {
    return;
  }
  progressPercent = rounded;
  postMessage({
    percent: rounded,
    type: "model-progress",
  } satisfies VoiceWorkerResponse);
}

/** Dedicated workers expose WebGPU behind navigator.gpu. */
function isWebGpuAvailable(): boolean {
  try {
    return typeof navigator !== "undefined" && navigator.gpu !== undefined;
  } catch {
    return false;
  }
}

/**
 * Selected by the settings page and sent before the first synthesis. It only
 * matters until an adapter is created; changing it later restarts the worker
 * (the manager owns that lifecycle).
 */
let gpuPreference: VoiceGpuPreference = "high-performance";

interface AdapterInfoLike {
  readonly architecture?: string;
  readonly description?: string;
  readonly device?: string;
  readonly vendor?: string;
}

/**
 * The proper way to pin ONNX Runtime to a GPU: request the adapter ourselves,
 * then hand that exact adapter to `env.backends.onnx.webgpu.adapter` before
 * the first session is created. ORT reads this value instead of making its own
 * `requestAdapter()` call, so the settings choice cannot be overridden by the
 * browser's default adapter.
 */
async function requestSelectedAdapter(): Promise<GPUAdapter | null> {
  const gpu = typeof navigator === "undefined" ? undefined : navigator.gpu;
  if (gpu === undefined) {
    return null;
  }
  const options =
    gpuPreference === "auto" || gpuPreference === "wasm"
      ? undefined
      : ({ powerPreference: gpuPreference as GPUPowerPreference } as const);
  return await gpu.requestAdapter(options);
}

function bindAdapterToOnnxRuntime(adapter: GPUAdapter): void {
  const onnxBackend = env.backends.onnx as unknown as
    | { webgpu?: { adapter?: GPUAdapter } }
    | undefined;
  if (onnxBackend === undefined) {
    throw new Error("ONNX Runtime backend environment is unavailable");
  }
  onnxBackend.webgpu = { ...onnxBackend.webgpu, adapter };
}

function logSelectedAdapter(adapter: GPUAdapter): void {
  const { info } = adapter as unknown as { info?: AdapterInfoLike };
  narrationLog(
    "WebGPU adapter:",
    info?.description ?? "",
    info?.vendor ?? "unknown vendor",
    info?.architecture ?? "",
    info?.device ?? ""
  );
}

async function loadEnginePlan(plan: EnginePlan): Promise<KokoroTTS> {
  const modelId = modelIdForPlan(plan);
  narrationLog(`loading Kokoro model (${plan.device} ${plan.dtype})`, modelId);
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
    // Model download is sizeable (~330MB fp32 on GPU, ~80MB q8 on WASM):
    // stream progress back so the UI keeps a "downloading narration model"
    // state across the potential two-attempt load path.
    progress_callback: (progress: { progress?: number; status?: string }) => {
      if (
        progress.status === "progress" &&
        typeof progress.progress === "number"
      ) {
        postModelProgress(progress.progress);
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

/** Loads the first surviving plan; clears itself on rejection for retry. */
async function loadFirstAvailableEngine(): Promise<LoadedEngine> {
  // Sequential on purpose: attempting plans in order means the fallback
  // engine only downloads when the fast path is truly unusable.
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
      return { plan: { ...plan }, tts };
    } catch (loadError: unknown) {
      rejectedPlanIndexes.add(planIndex);
      narrationLog(
        `${plan.device} ${plan.dtype} engine failed:`,
        loadError instanceof Error ? loadError.message : String(loadError)
      );
    }
  }
  throw new Error("No usable Kokoro engine (all plans rejected)");
}

/** Cached with the same never-cache-a-rejection rule as before. */
function getEngine(): Promise<LoadedEngine> {
  if (engineLoad === null) {
    const pendingLoad = loadFirstAvailableEngine();
    engineLoad = pendingLoad;
    void (async () => {
      try {
        await pendingLoad;
      } catch {
        // A failed load must NOT be cached: the rejected promise used to
        // stick around forever, so one WebGPU/runtime hiccup silenced
        // narration until a full reload. Reset so the next sentence retries.
        engineLoad = null;
      }
    })();
  }
  return engineLoad;
}

/** Blacklists the current engine's plan and clears the cached engine. */
function rejectCurrentEngine(loadedEngine: LoadedEngine): void {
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

/** Float32 samples -> 16-bit PCM mono WAV bytes. */
function encodeWavPcm16(
  samples: Float32Array,
  sampleRate: number
): ArrayBuffer {
  const sampleCount = samples.length;
  const bytesPerSample = 2;
  const dataByteLength = sampleCount * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeString = (offset: number, text: string): void => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.codePointAt(index) ?? 0);
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint16(16, 16, true);
  // 1 = linear PCM
  view.setUint16(20, 1, true);
  // mono channel
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataByteLength, true);

  let sampleIndex = 0;
  while (sampleIndex < sampleCount) {
    const sample = samples[sampleIndex] ?? 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(
      44 + sampleIndex * bytesPerSample,
      clamped * PCM16_MAX_AMPLITUDE,
      true
    );
    sampleIndex += 1;
  }
  return buffer;
}

/**
 * Kokoro rejects unknown voice ids, while persisted preferences carry plain
 * strings: validate against the loaded model's voice table and fall back to
 * kokoro's own default ("af_heart") on a mismatch.
 */
function resolveKokoroVoice(
  tts: KokoroTTS,
  requestedVoiceId: string
): NonNullable<GenerateOptions["voice"]> {
  return Object.hasOwn(tts.voices, requestedVoiceId)
    ? (requestedVoiceId as NonNullable<GenerateOptions["voice"]>)
    : "af_heart";
}

/** Synthesizes on the given engine (already probe-verified or WASM). */
async function synthesizeOnEngine(
  loadedEngine: LoadedEngine,
  request: VoiceWorkerRequest & { type: "synthesize" }
): Promise<{ audio: Float32Array; sampleRate: number }> {
  const audio = await loadedEngine.tts.generate(request.text, {
    speed: request.speed,
    voice: resolveKokoroVoice(loadedEngine.tts, request.voiceId),
  });
  return { audio: audio.audio, sampleRate: audio.sampling_rate };
}

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

/**
 * Renders one request: WebGPU engines verify output through the speech probe
 * before the audio leaves the worker, rebuilding on WASM once per request,
 * so a broken GPU path never ships static to the player.
 */
async function renderRequest(
  request: VoiceWorkerRequest & { type: "synthesize" }
): Promise<{
  audio: Float32Array;
  device: EnginePlan["device"];
  sampleRate: number;
}> {
  let loadedEngine = await getEngine();
  let synthesis = await synthesizeOnEngine(loadedEngine, request);

  if (
    loadedEngine.plan.device === "webgpu" &&
    !audioLooksLikeSpeech(synthesis.audio)
  ) {
    const stats = probeAudioSamples(synthesis.audio);
    narrationLog(
      "WebGPU output failed the speech probe:",
      `min=${stats.min.toFixed(3)}`,
      `max=${stats.max.toFixed(3)}`,
      `rms=${stats.rms.toFixed(3)}`,
      "rebuilding on fallback engine"
    );
    rejectCurrentEngine(loadedEngine);
    loadedEngine = await getEngine();
    synthesis = await synthesizeOnEngine(loadedEngine, request);
  }
  return { ...synthesis, device: loadedEngine.plan.device };
}

// oxlint-disable-next-line unicorn/prefer-add-event-listener -- the worker owns exactly one message protocol; the on* handler states that single-subscriber intent
workerScope.onmessage = async (event: MessageEvent<VoiceWorkerRequest>) => {
  const request = event.data;
  if (request.type === "configure") {
    const { gpuPreference: nextGpuPreference } = request;
    gpuPreference = nextGpuPreference;
    return;
  }
  if (request.type === "warm") {
    // Pay the model download/load up front so the first spoken sentence does
    // not wait behind it. Failures surface through the next synthesis retry.
    void (async () => {
      try {
        await getEngine();
      } catch (warmError: unknown) {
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
  try {
    const synthesisStartedAt = performance.now();
    const { audio, device, sampleRate } = await renderRequest(request);
    const inferenceMs = Math.max(
      0,
      Math.round(performance.now() - synthesisStartedAt)
    );
    const stats = probeAudioSamples(audio);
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
};
