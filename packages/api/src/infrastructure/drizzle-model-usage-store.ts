import type { Database } from "@curio/db";
import { modelUsage } from "@curio/db/schema/chat";
import { eq, sql } from "drizzle-orm";
import { Effect } from "effect";

import type { ModelUsageRecord } from "../domain/model-usage";
import { ModelUsageOperationFailed } from "../domain/model-usage-operation-failed";
import type { ModelUsageStoreContract } from "../services/model-usage-store";
import { withStoreError } from "./store-errors";

interface ModelUsageRow {
  readonly scopeId: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  readonly estimatedCostMicros: number | null;
  readonly updatedAt: Date;
}

const withUsageError = (operation: string) =>
  withStoreError({
    errorConstructor: ModelUsageOperationFailed,
    operation,
  });

function toRecord(row: ModelUsageRow) {
  const record: ModelUsageRecord = {
    estimatedCostMicros: row.estimatedCostMicros,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    scopeId: row.scopeId,
    totalTokens: row.totalTokens,
    updatedAt: row.updatedAt.toISOString(),
  };

  return record;
}

const usageSelection = {
  estimatedCostMicros: modelUsage.estimatedCostMicros,
  inputTokens: modelUsage.inputTokens,
  outputTokens: modelUsage.outputTokens,
  scopeId: modelUsage.scopeId,
  totalTokens: modelUsage.totalTokens,
  updatedAt: modelUsage.updatedAt,
} as const;

export function createDrizzleModelUsageStore(database: Database) {
  return {
    getUsage: (scopeId) =>
      withUsageError("getUsage")(
        Effect.tryPromise(() =>
          database
            .select(usageSelection)
            .from(modelUsage)
            .where(eq(modelUsage.scopeId, scopeId))
            .limit(1)
        )
      ).pipe(Effect.map((rows) => rows[0] ? toRecord(rows[0]) : null)),

    recordUsage: (delta) =>
      withUsageError("recordUsage")(
        Effect.tryPromise(() =>
          database
            .insert(modelUsage)
            .values({
              estimatedCostMicros: delta.estimatedCostMicros,
              inputTokens: delta.inputTokens,
              outputTokens: delta.outputTokens,
              scopeId: delta.scopeId,
              totalTokens: delta.totalTokens,
            })
            .onConflictDoUpdate({
              set: {
                estimatedCostMicros: sql`case when excluded.estimated_cost_micros is null then ${modelUsage.estimatedCostMicros} when ${modelUsage.estimatedCostMicros} is null then excluded.estimated_cost_micros else ${modelUsage.estimatedCostMicros} + excluded.estimated_cost_micros end`,
                inputTokens: sql`${modelUsage.inputTokens} + excluded.input_tokens`,
                outputTokens: sql`${modelUsage.outputTokens} + excluded.output_tokens`,
                totalTokens: sql`${modelUsage.totalTokens} + excluded.total_tokens`,
                updatedAt: new Date(),
              },
              target: modelUsage.scopeId,
            })
        )
      ),
  } satisfies ModelUsageStoreContract;
}
