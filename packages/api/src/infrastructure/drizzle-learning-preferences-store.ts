import type { Database } from "@curio/db";
import { userLearningPreferences } from "@curio/db/schema/learning-preferences";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";

import {
  normalizeModuleKinds,
  LearningPreferencesOperationFailed,
} from "../domain/learning-preferences";
import type {
  LearningPreferencesStoreContract,
  LearningPreferencesRecord,
} from "../services/learning-preferences-store";
import { withStoreError } from "./store-errors";

const withLearningError = (operation: string) =>
  withStoreError({
    errorConstructor: LearningPreferencesOperationFailed,
    operation,
  });

const preferencesSelection = {
  customInstructions: userLearningPreferences.customInstructions,
  moduleKinds: userLearningPreferences.moduleKinds,
} as const;

/** Stored text rows are untrusted (older builds, manual edits): keep only
 * module kinds the product still ships, defaulting to all of them. */
function toRecord(row: {
  readonly customInstructions: string;
  readonly moduleKinds: readonly string[];
}): LearningPreferencesRecord {
  return {
    customInstructions: row.customInstructions,
    moduleKinds: normalizeModuleKinds(row.moduleKinds),
  };
}

export function createDrizzleLearningPreferencesStore(
  database: Database
): LearningPreferencesStoreContract {
  return {
    get: (userId) =>
      withLearningError("getLearningPreferences")(
        Effect.tryPromise(() =>
          database
            .select(preferencesSelection)
            .from(userLearningPreferences)
            .where(eq(userLearningPreferences.userId, userId))
            .limit(1)
        )
      ).pipe(
        Effect.map((rows) =>
          Option.getOrNull(Option.fromNullishOr(rows.at(0)))
        ),
        Effect.map((row) => (row === null ? null : toRecord(row)))
      ),

    set: ({ customInstructions, moduleKinds, userId }) =>
      withLearningError("setLearningPreferences")(
        Effect.tryPromise(async () => {
          const storedKinds = normalizeModuleKinds(moduleKinds);
          const insertedRows = await database
            .insert(userLearningPreferences)
            .values({ customInstructions, moduleKinds: storedKinds, userId })
            .onConflictDoUpdate({
              set: { customInstructions, moduleKinds: storedKinds },
              target: userLearningPreferences.userId,
            })
            .returning(preferencesSelection);
          const insertedRow = insertedRows.at(0);
          if (insertedRow === undefined) {
            throw new Error("Learning preferences upsert returned no rows");
          }
          return toRecord(insertedRow);
        })
      ),
  };
}
