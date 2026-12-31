export interface ModelUsageRecord {
  readonly scopeId: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  /** Estimated USD cost in micro-dollars; null when pricing is unknown. */
  readonly estimatedCostMicros: number | null;
  readonly updatedAt: string;
}

export interface ModelUsageDelta {
  readonly scopeId: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  readonly estimatedCostMicros: number | null;
}

export function createModelUsageDelta({
  inputTokens,
  outputTokens,
  scopeId,
  estimatedCostMicros,
}: {
  readonly scopeId: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly estimatedCostMicros: number | null;
}) {
  const safeInput = Math.max(0, Math.round(inputTokens));
  const safeOutput = Math.max(0, Math.round(outputTokens));

  const delta: ModelUsageDelta = {
    estimatedCostMicros,
    inputTokens: safeInput,
    outputTokens: safeOutput,
    scopeId,
    totalTokens: safeInput + safeOutput,
  };

  return delta;
}
