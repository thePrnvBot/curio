import type { Database } from "@curio/db";
import { userModelSettings } from "@curio/db/schema/model-settings";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";

import { ModelOperationFailed } from "../domain/model-settings";
import type {
  ModelSettingsStoreContract,
  UserModelProvider,
  UserModelSettingsRecord,
} from "../services/model-settings-store";
import type { ApiKeyCipher } from "./api-key-cipher";
import { withStoreError } from "./store-errors";

interface UserModelSettingsRow {
  readonly apiKey: string | null;
  readonly baseUrl: string | null;
  readonly model: string;
  readonly provider: string;
}

interface ModelSettingsConflictSet {
  apiKey?: string | null;
  baseUrl: string | null;
  model: string;
  provider: UserModelProvider;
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

function rowToRecord(row: UserModelSettingsRow, cipher: ApiKeyCipher) {
  const record: UserModelSettingsRecord = {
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
  apiKey: userModelSettings.apiKey,
  baseUrl: userModelSettings.baseUrl,
  model: userModelSettings.model,
  provider: userModelSettings.provider,
} as const;

export function createDrizzleModelSettingsStore(
  database: Database,
  cipher: ApiKeyCipher
) {
  return {
    getUserModelSettings: (userId) =>
      withModelError("getUserModelSettings")(
        Effect.tryPromise(() =>
          database
            .select(settingsSelection)
            .from(userModelSettings)
            .where(eq(userModelSettings.userId, userId))
            .limit(1)
        )
      ).pipe(
        Effect.map((rows) =>
          Option.getOrNull(Option.fromNullishOr(rows.at(0)))
        ),
        Effect.map((row) => (row === null ? null : rowToRecord(row, cipher)))
      ),

    setUserModelSettings: ({ apiKey, baseUrl, model, provider, userId }) =>
      withModelError("setUserModelSettings")(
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
            .insert(userModelSettings)
            .values({
              apiKey: storedApiKey ?? null,
              baseUrl,
              model,
              provider,
              userId,
            })
            .onConflictDoUpdate({
              set: conflictSet,
              target: userModelSettings.userId,
            })
            .returning(settingsSelection);

          const insertedRow = insertedRows.at(0);

          if (insertedRow === undefined) {
            throw new Error("Model settings upsert returned no rows");
          }

          return rowToRecord(insertedRow, cipher);
        })
      ),

    clearUserModelSettings: (userId) =>
      withModelError("clearUserModelSettings")(
        Effect.tryPromise(() =>
          database
            .delete(userModelSettings)
            .where(eq(userModelSettings.userId, userId))
        )
      ).pipe(Effect.asVoid),
  } satisfies ModelSettingsStoreContract;
}
