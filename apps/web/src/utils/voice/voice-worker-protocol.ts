import type { VoiceGpuPreference } from "./voice-cache";
import type { VoiceEngineInfo, VoiceEnginePlan } from "./voice-engine-plan";

export type VoiceWorkerFailureStage =
  | "load"
  | "warmup"
  | "runtime"
  | "timeout"
  | "device-lost";

export interface VoiceCatalogEntry {
  /** e.g. "af_heart" */
  readonly voiceId: string;
  /** Human-facing name, e.g. "Heart". */
  readonly displayName: string;
  /** Kokoro language code, e.g. "en-us". */
  readonly languageCode: string;
  /** "female" | "male" (Kokoro's own metadata). */
  readonly gender: string;
  /** Kokoro's published overall grade, e.g. "A". */
  readonly grade: string;
}

export type VoiceWorkerRequest =
  | {
      readonly gpuPreference: VoiceGpuPreference;
      readonly plan: VoiceEnginePlan;
      readonly type: "configure";
    }
  | {
      readonly speed: number;
      readonly type: "warm";
      readonly voiceId: string;
    }
  | {
      readonly id: number;
      readonly speed: number;
      readonly text: string;
      readonly type: "synthesize";
      readonly voiceId: string;
    };

export type VoiceWorkerResponse =
  | {
      readonly engine: VoiceEngineInfo;
      readonly type: "model-ready";
    }
  | {
      readonly message: string;
      readonly stage: VoiceWorkerFailureStage;
      readonly type: "engine-failed";
    }
  | {
      readonly percent: number;
      readonly type: "model-progress";
    }
  | {
      readonly durationMs: number;
      readonly id: number;
      readonly ok: true;
      readonly sampleRate: number;
      readonly type: "synthesis";
      /** PCM-encoded WAV bytes (16-bit). */
      readonly wav: ArrayBuffer;
    }
  | {
      readonly id: number;
      readonly message: string;
      readonly ok: false;
      readonly type: "synthesis";
    };
