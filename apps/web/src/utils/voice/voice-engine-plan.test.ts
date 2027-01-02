import { describe, expect, it } from "vitest";

import {
  enginePlanKey,
  enginePlansForGpuPreference,
  selectEnginePlansForAttempt,
  VOICE_ENGINE_PLANS,
  WASM_ENGINE_PLAN,
  WEBGPU_ENGINE_PLAN,
} from "./voice-engine-plan";

describe("enginePlansForGpuPreference", () => {
  it("tries WebGPU before falling back to WASM", () => {
    expect(enginePlansForGpuPreference("high-performance")).toEqual(
      VOICE_ENGINE_PLANS
    );
    expect(enginePlansForGpuPreference("auto")).toEqual(VOICE_ENGINE_PLANS);
    expect(enginePlansForGpuPreference("low-power")).toEqual(
      VOICE_ENGINE_PLANS
    );
  });

  it("keeps CPU-only narration on WASM", () => {
    expect(enginePlansForGpuPreference("wasm")).toEqual([WASM_ENGINE_PLAN]);
  });
});

describe("selectEnginePlansForAttempt", () => {
  it("drops rejected plans for the rest of the session", () => {
    const rejectedPlans = new Set([enginePlanKey(WEBGPU_ENGINE_PLAN)]);

    const candidates = selectEnginePlansForAttempt({
      allowRetryRejected: false,
      gpuPreference: "high-performance",
      rejectedPlans,
    });

    expect(candidates).toEqual([WASM_ENGINE_PLAN]);
  });

  it("clears rejections only when the caller explicitly retries", () => {
    const rejectedPlans = new Set([
      enginePlanKey(WEBGPU_ENGINE_PLAN),
      enginePlanKey(WASM_ENGINE_PLAN),
    ]);

    expect(
      selectEnginePlansForAttempt({
        allowRetryRejected: false,
        gpuPreference: "auto",
        rejectedPlans,
      })
    ).toEqual([]);
    expect(rejectedPlans.size).toBe(2);
    expect(
      selectEnginePlansForAttempt({
        allowRetryRejected: true,
        gpuPreference: "auto",
        rejectedPlans,
      })
    ).toEqual(VOICE_ENGINE_PLANS);
    expect(rejectedPlans.size).toBe(0);
  });
});

describe("voice engine plans", () => {
  it("pins distinct model revisions", () => {
    expect(WEBGPU_ENGINE_PLAN.revision).toHaveLength(40);
    expect(WASM_ENGINE_PLAN.revision).toHaveLength(40);
    expect(enginePlanKey(WEBGPU_ENGINE_PLAN)).not.toBe(
      enginePlanKey(WASM_ENGINE_PLAN)
    );
  });
});
