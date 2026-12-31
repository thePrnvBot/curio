import type { Effect } from "effect";
import { Context } from "effect";

import type { ModelProviderId } from "../domain/model-provider-registry";
import type { ModelOperationFailed } from "../domain/model-operation-failed";

export type ModelSettingsProvider = ModelProviderId;

export interface ModelSettingsRecord {
  readonly provider: ModelSettingsProvider;
  readonly model: string;
  readonly baseUrl: string | null;
  readonly apiKey: string | null;
}

export interface ModelSettingsInput {
  readonly provider: ModelSettingsProvider;
  readonly model: string;
  readonly baseUrl: string | null;
  /** undefined = leave the stored key unchanged; null = clear it. */
  readonly apiKey: string | null | undefined;
}

export interface ModelSettingsStoreContract {
  /** Null when no settings override the server default. */
  readonly getModelSettings: () => Effect.Effect<
    ModelSettingsRecord | null,
    ModelOperationFailed
  >;
  readonly setModelSettings: (
    settingsInput: ModelSettingsInput
  ) => Effect.Effect<ModelSettingsRecord, ModelOperationFailed>;
  /** Restores the server default provider. */
  readonly clearModelSettings: () => Effect.Effect<void, ModelOperationFailed>;
}

export class ModelSettingsStore extends Context.Service<
  ModelSettingsStore,
  ModelSettingsStoreContract
>()("curio/ModelSettingsStore") {}
