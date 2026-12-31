import { ModelCredentialRequired } from "../domain/model-credential-required";
import { hasApiKey } from "../domain/model-credentials";
import { MODEL_PROVIDERS } from "../domain/model-provider-registry";
import type {
  ModelSettingsProvider,
  ModelSettingsRecord,
} from "../services/model-settings-store";

export interface ProviderCredentialInput {
  /** undefined = keep the saved key; null = clear it; string = replace it. */
  readonly apiKey: string | null | undefined;
  readonly baseUrl: string | null;
  readonly existingSettings: Pick<
    ModelSettingsRecord,
    "apiKey" | "provider"
  > | null;
  readonly provider: ModelSettingsProvider;
}

export type ProviderCredentialResolution =
  | { readonly ok: true }
  | { readonly error: ModelCredentialRequired; readonly ok: false };

/**
 * Credential rule for saving model settings: a custom base URL may only be
 * used with a supplied key. The deployment key is never a fallback for
 * `openai-compatible`, which is why a custom endpoint without a usable key
 * fails before anything is written.
 */
export function resolveProviderCredential({
  apiKey,
  baseUrl,
  existingSettings,
  provider,
}: ProviderCredentialInput) {
  const okResolution: ProviderCredentialResolution = { ok: true };

  if (MODEL_PROVIDERS[provider].usesServerKeyFallback) {
    return okResolution;
  }

  if (hasApiKey(apiKey)) {
    return okResolution;
  }

  if (apiKey === undefined) {
    const savedKeyIsUsable =
      existingSettings !== null &&
      existingSettings.provider === "openai-compatible" &&
      hasApiKey(existingSettings.apiKey);

    if (savedKeyIsUsable) {
      return okResolution;
    }
  }

  const errorResolution: ProviderCredentialResolution = {
    error: new ModelCredentialRequired({
      baseUrl: baseUrl ?? "",
      provider,
    }),
    ok: false,
  };

  return errorResolution;
}
