import type { VoiceGpuPreference } from "./voice-cache";

export type VoiceEngineDevice = "webgpu" | "wasm";

export type VoiceEngineDtype = "fp32" | "q8";

export interface VoiceEngineInfo {
  readonly device: VoiceEngineDevice;
  readonly dtype: VoiceEngineDtype;
}

export interface VoiceEnginePlan extends VoiceEngineInfo {
  readonly modelId: string;
  readonly revision: string;
}

/**
 * ORT's WebGPU ConvTranspose mis-renders Kokoro's vocoder upsampling layer.
 * This model revision is the official fp32 graph with those nodes rewritten to
 * zero-insertion upsampling plus Conv, which produces clean audio on WebGPU.
 */
export const WEBGPU_MODEL_ID = "DevAmarnadhCG/Kokoro-82M-v1.0-ONNX-webgpu";
export const WEBGPU_MODEL_REVISION = "7d1a298d7e12fbfdd1e24a1d35f6c5181a0ad41a";
export const WASM_MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
export const WASM_MODEL_REVISION = "1939ad2a8e416c0acfeecc08a694d14ef25f2231";

export const WEBGPU_ENGINE_PLAN: VoiceEnginePlan = {
  device: "webgpu",
  dtype: "fp32",
  modelId: WEBGPU_MODEL_ID,
  revision: WEBGPU_MODEL_REVISION,
};

export const WASM_ENGINE_PLAN: VoiceEnginePlan = {
  device: "wasm",
  dtype: "q8",
  modelId: WASM_MODEL_ID,
  revision: WASM_MODEL_REVISION,
};

/** Preferred order for GPU-enabled preferences; CPU-only selects WASM alone. */
export const VOICE_ENGINE_PLANS: readonly VoiceEnginePlan[] = [
  WEBGPU_ENGINE_PLAN,
  WASM_ENGINE_PLAN,
];

export function enginePlanKey(plan: VoiceEnginePlan) {
  return `${plan.device}:${plan.dtype}:${plan.modelId}@${plan.revision}`;
}

export function enginePlansForGpuPreference(gpuPreference: VoiceGpuPreference) {
  return gpuPreference === "wasm" ? [WASM_ENGINE_PLAN] : VOICE_ENGINE_PLANS;
}

export function selectEnginePlansForAttempt({
  allowRetryRejected,
  gpuPreference,
  rejectedPlans,
}: {
  readonly allowRetryRejected: boolean;
  readonly gpuPreference: VoiceGpuPreference;
  readonly rejectedPlans: Set<string>;
}) {
  const preferredPlans = enginePlansForGpuPreference(gpuPreference);

  let candidates = preferredPlans.filter(
    (plan) => !rejectedPlans.has(enginePlanKey(plan))
  );

  if (candidates.length === 0 && allowRetryRejected) {
    for (const plan of preferredPlans) {
      rejectedPlans.delete(enginePlanKey(plan));
    }

    candidates = [...preferredPlans];
  }

  return candidates;
}
