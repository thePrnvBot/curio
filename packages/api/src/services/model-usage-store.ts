import type { Effect } from "effect";
import { Context } from "effect";

import type { ModelUsageOperationFailed } from "../domain/model-usage-operation-failed";
import type {
  ModelUsageDelta,
  ModelUsageRecord,
} from "../domain/model-usage";

export interface ModelUsageStoreContract {
  /** Null when no model call has been recorded for this scope yet. */
  readonly getUsage: (
    scopeId: string
  ) => Effect.Effect<ModelUsageRecord | null, ModelUsageOperationFailed>;
  /** Atomically adds one call's tokens and estimated cost to the scope. */
  readonly recordUsage: (
    delta: ModelUsageDelta
  ) => Effect.Effect<void, ModelUsageOperationFailed>;
}

export class ModelUsageStore extends Context.Service<
  ModelUsageStore,
  ModelUsageStoreContract
>()("curio/ModelUsageStore") {}
