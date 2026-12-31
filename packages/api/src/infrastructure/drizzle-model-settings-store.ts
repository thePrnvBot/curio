import type { Database } from "@curio/db";
import { modelSettings } from "@curio/db/schema/model-settings";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";

import { ModelOperationFailed } from "../domain/model-operation-failed";
import type {
  ModelSettingsProvider,
  ModelSettingsRecord,
  ModelSettingsStoreContract,
} from "../services/model-settings-store";
import type { ApiKeyCipher } from "./api-key-cipher";
import { withStoreError } from "./store-errors";

const MODEL_SETTINGS_ID = "default";

interface ModelSettingsRow {
  readonly apiKey: string | null;
  readonly baseUrl: string | null;
  readonly model: string;
  readonly provider: string;
}

interface ModelSettingsConflictSet {
  apiKey?: string | null;
  baseUrl: string | null;
  model: string;
  provider: ModelSettingsProvider;
}

function normalizeProvider(provider: string) {
  return provider === "openai" ? "openai" : "openai-compatible";
}

/**
 * The apiKey upsert tri-state: `undefined` preserves the stored key, `null`
 * (or an empty string) clears it, any other value is encrypted and replaces
 * it. Never let undefined collapse into null.
 */
export function resolveStoredApiKey(
  apiKey: string | null | undefined,
  cipher: Pick<ApiKeyCipher, "encrypt">
) {
  let resolved: string | null | undefined;

  if (apiKey === null || apiKey === "") {
    resolved = null;
  } else if (apiKey !== undefined) {
    resolved = cipher.encrypt(apiKey);
  }

  return resolved;
}

function rowToRecord(row: ModelSettingsRow, cipher: ApiKeyCipher) {
  const record: ModelSettingsRecord = {
    apiKey:
      row.apiKey === null || row.apiKey === ""
        ? null
        : cipher.decrypt(row.apiKey),
    baseUrl: row.baseUrl,
    model: row.model,
    provider: normalizeProvider(row.provider),
  };

  return record;
}

const withModelError = (operation: string) =>
  withStoreError({
    errorConstructor: ModelOperationFailed,
    operation,
  });

const settingsSelection = {
  apiKey: modelSettings.apiKey,
  baseUrl: modelSettings.baseUrl,
  model: modelSettings.model,
  provider: modelSettings.provider,
} as const;

export function createDrizzleModelSettingsStore(
  database: Database,
  cipher: ApiKeyCipher
) {
  return {
    getModelSettings: () =>
      withModelError("getModelSettings")(
        Effect.tryPromise(() =>
          database
            .select(settingsSelection)
            .from(modelSettings)
            .where(eq(modelSettings.id, MODEL_SETTINGS_ID))
            .limit(1)
        )
      ).pipe(
        Effect.map((rows) =>
          Option.getOrNull(Option.fromNullishOr(rows.at(0)))
        ),
        Effect.map((row) => (row === null ? null : rowToRecord(row, cipher)))
      ),

    setModelSettings: ({ apiKey, baseUrl, model, provider }) =>
      withModelError("setModelSettings")(
        Effect.tryPromise(async () => {
          const storedApiKey = resolveStoredApiKey(apiKey, cipher);

          const conflictSet: ModelSettingsConflictSet = {
            baseUrl,
            model,
            provider,
          };

          if (storedApiKey !== undefined) {
            conflictSet.apiKey = storedApiKey;
          }

          const insertedRows = await database
            .insert(modelSettings)
            .values({
              apiKey: storedApiKey ?? null,
              baseUrl,
              id: MODEL_SETTINGS_ID,
              model,
              provider,
            })
            .onConflictDoUpdate({
              set: conflictSet,
              target: modelSettings.id,
            })
            .returning(settingsSelection);

          const insertedRow = insertedRows.at(0);

          if (insertedRow === undefined) {
            throw new Error("Model settings upsert returned no rows");
          }

          return rowToRecord(insertedRow, cipher);
        })
      ),

    clearModelSettings: () =>
      withModelError("clearModelSettings")(
        Effect.tryPromise(() =>
          database
            .delete(modelSettings)
            .where(eq(modelSettings.id, MODEL_SETTINGS_ID))
        )
      ).pipe(Effect.asVoid),
  } satisfies ModelSettingsStoreContract;
}
