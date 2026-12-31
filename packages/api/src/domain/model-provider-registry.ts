export const MODEL_PROVIDER_IDS = ["openai", "openai-compatible"] as const;

export type ModelProviderId = (typeof MODEL_PROVIDER_IDS)[number];

export interface ModelProviderDefinition {
  readonly id: ModelProviderId;
  readonly label: string;
  /** Custom endpoints require their own base URL. */
  readonly requiresBaseUrl: boolean;
  /** Only the fixed OpenAI provider may use the deployment/server key. */
  readonly usesServerKeyFallback: boolean;
  /** Whether the provider's stored key can be explicitly cleared. */
  readonly removableKey: boolean;
}

/** Declarative provider definitions shared by settings UI and API guards. */
export const MODEL_PROVIDERS = {
  openai: {
    id: "openai",
    label: "OpenAI",
    removableKey: true,
    requiresBaseUrl: false,
    usesServerKeyFallback: true,
  },
  "openai-compatible": {
    id: "openai-compatible",
    label: "OpenAI-compatible",
    removableKey: false,
    requiresBaseUrl: true,
    usesServerKeyFallback: false,
  },
} as const satisfies Record<ModelProviderId, ModelProviderDefinition>;
