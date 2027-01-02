import type { VoiceWorkerFailureStage } from "./voice-worker-protocol";

export class VoiceEngineFailureError extends Error {
  readonly stage: VoiceWorkerFailureStage;

  constructor(stage: VoiceWorkerFailureStage, message: string) {
    super(message);
    this.name = "VoiceEngineFailureError";
    this.stage = stage;
  }
}
