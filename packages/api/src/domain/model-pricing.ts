import { MODELS_DEV_PRICING_SNAPSHOT } from "./model-pricing-snapshot";

export { MODELS_DEV_SNAPSHOT_DATE } from "./model-pricing-snapshot";

function lookupPricing(modelId: string) {
  const normalized = modelId.trim().toLowerCase();

  return (
    MODELS_DEV_PRICING_SNAPSHOT[normalized] ??
    MODELS_DEV_PRICING_SNAPSHOT[normalized.split("/").at(-1) ?? ""]
  );
}

/**
 * Models.dev prices are USD per million tokens, so multiplying by token
 * counts yields micro-dollars directly (1e-6 USD units). Unknown models return
 * null rather than silently reporting a free call.
 */
export function estimateUsageCostMicros(
  modelId: string,
  inputTokens: number,
  outputTokens: number
) {
  const pricing = lookupPricing(modelId);

  if (pricing === undefined) {
    return null;
  }

  if (
    !(Number.isFinite(inputTokens) && Number.isFinite(outputTokens)) ||
    inputTokens < 0 ||
    outputTokens < 0
  ) {
    return null;
  }

  return Math.round(
    inputTokens * pricing.input + outputTokens * pricing.output
  );
}
