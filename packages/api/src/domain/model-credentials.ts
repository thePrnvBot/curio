import { MODEL_PROVIDERS } from "./model-provider-registry";
import type { ModelProviderId } from "./model-provider-registry";

/** True when a user-supplied or stored key has non-whitespace content. */
export function hasApiKey(apiKey: string | null | undefined) {
  return apiKey !== null && apiKey !== undefined && apiKey.trim() !== "";
}

/**
 * The fail-closed rule for saved model settings: a custom endpoint may only
 * run when both a key and a base URL are present. The fixed OpenAI provider
 * may fall back to the deployment key.
 */
export function hasCompleteCompatibleCredential(settings: {
  readonly apiKey: string | null;
  readonly baseUrl: string | null;
  readonly provider: ModelProviderId;
}) {
  const provider = MODEL_PROVIDERS[settings.provider];

  if (!provider.requiresBaseUrl) {
    return true;
  }

  return (
    hasApiKey(settings.apiKey) &&
    settings.baseUrl !== null &&
    settings.baseUrl.trim() !== ""
  );
}
