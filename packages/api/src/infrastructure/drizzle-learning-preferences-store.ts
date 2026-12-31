import type { Database } from "@curio/db";
import { learningPreferences } from "@curio/db/schema/learning-preferences";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";

import { normalizeModuleKinds } from "../domain/learning-preferences";
import { LearningPreferencesOperationFailed } from "../domain/learning-preferences-operation-failed";
import type { LearningPreferencesStoreContract } from "../services/learning-preferences-store";
import { withStoreError } from "./store-errors";

const LEARNING_PREFERENCES_ID = "default";

const withLearningError = (operation: string) =>
  withStoreError({
    errorConstructor: LearningPreferencesOperationFailed,
    operation,
  });

const preferencesSelection = {
  customInstructions: learningPreferences.customInstructions,
  moduleKinds: learningPreferences.moduleKinds,
} as const;

function toRecord(row: {
  readonly customInstructions: string;
  readonly moduleKinds: readonly string[];
}) {
  return {
    customInstructions: row.customInstructions,
    moduleKinds: normalizeModuleKinds(row.moduleKinds),
  };
}

export function createDrizzleLearningPreferencesStore(database: Database) {
  return {
    get: () =>
      withLearningError("getLearningPreferences")(
        Effect.tryPromise(() =>
          database
            .select(preferencesSelection)
            .from(learningPreferences)
            .where(eq(learningPreferences.id, LEARNING_PREFERENCES_ID))
            .limit(1)
        )
      ).pipe(
        Effect.map((rows) =>
          Option.getOrNull(Option.fromNullishOr(rows.at(0)))
        ),
        Effect.map((row) => (row === null ? null : toRecord(row)))
      ),

    set: ({ customInstructions, moduleKinds }) =>
      withLearningError("setLearningPreferences")(
        Effect.tryPromise(async () => {
          const storedKinds = normalizeModuleKinds(moduleKinds);

          const insertedRows = await database
            .insert(learningPreferences)
            .values({
              customInstructions,
              id: LEARNING_PREFERENCES_ID,
              moduleKinds: storedKinds,
            })
            .onConflictDoUpdate({
              set: { customInstructions, moduleKinds: storedKinds },
              target: learningPreferences.id,
            })
            .returning(preferencesSelection);

          const insertedRow = insertedRows.at(0);

          if (insertedRow === undefined) {
            throw new Error("Learning preferences upsert returned no rows");
          }

          return toRecord(insertedRow);
        })
      ),
  } satisfies LearningPreferencesStoreContract;
}
