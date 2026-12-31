import {
  MODEL_PROVIDERS,
} from "@curio/api/domain/model-provider-registry";
import type { ModelProviderId } from "@curio/api/domain/model-provider-registry";

/** What a save should do with the stored provider API key. */
export type ProviderKeyUpdate =
  | { readonly kind: "keep" }
  | { readonly kind: "clear" }
  | { readonly kind: "set"; readonly apiKey: string };

export type ProviderChoice = ModelProviderId;

/**
 * A custom endpoint cannot be saved without a key, so the explicit clear
 * action only makes sense for providers with removable keys. Removing a custom
 * provider goes through "Use default", which deletes the whole settings row.
 */
export function canRemoveProviderKey(provider: ProviderChoice) {
  return MODEL_PROVIDERS[provider].removableKey;
}

/**
 * A custom endpoint cannot rely on the deployment key. Save stays disabled
 * until the user supplies a key or a compatible key is already stored. Blank
 * still means "keep" when that saved key exists (plan 011), so editing just the
 * model ID never forces a re-entry.
 */
export function customProviderNeedsKey({
  hasApiKey,
  provider,
  savedSettings,
  typedKey,
}: {
  hasApiKey: boolean;
  provider: ProviderChoice;
  savedSettings: { readonly provider: ProviderChoice } | null | undefined;
  typedKey: string;
}) {
  if (MODEL_PROVIDERS[provider].usesServerKeyFallback) {
    return false;
  }

  if (typedKey.trim() !== "") {
    return false;
  }

  const hasSavedCompatibleKey =
    hasApiKey && savedSettings?.provider === provider;

  return !hasSavedCompatibleKey;
}

/**
 * The key field always renders blank because the saved key never leaves the
 * server. A blank field therefore means "keep" when a key is already stored,
 * and only an explicit clear action may remove it.
 */
export function resolveProviderKeyUpdate({
  clearRequested,
  hasSavedKey,
  typedKey,
}: {
  clearRequested: boolean;
  hasSavedKey: boolean;
  typedKey: string;
}) {
  if (clearRequested) {
    return { kind: "clear" } satisfies ProviderKeyUpdate;
  }

  const trimmed = typedKey.trim();

  if (trimmed !== "") {
    return { kind: "set", apiKey: trimmed } satisfies ProviderKeyUpdate;
  }

  return (
    hasSavedKey
      ? { kind: "keep" }
      : { kind: "clear" }
  ) satisfies ProviderKeyUpdate;
}

/** Maps the form intent to the router's tri-state apiKey contract. */
export function providerKeyUpdateToInput(update: ProviderKeyUpdate) {
  let input: string | null | undefined;

  if (update.kind === "clear") {
    input = null;
  } else if (update.kind === "set") {
    input = update.apiKey;
  }

  return input;
}
