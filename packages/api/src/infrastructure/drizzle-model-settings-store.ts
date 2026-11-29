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

function normalizeProvider(provider: string): UserModelProvider {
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
): string | null | undefined {
  if (apiKey === undefined) {
    return undefined;
  }
  if (apiKey === null || apiKey === "") {
    return null;
  }
  return cipher.encrypt(apiKey);
}

function rowToRecord(
  row: UserModelSettingsRow,
  cipher: ApiKeyCipher
): UserModelSettingsRecord {
  return {
    apiKey:
      row.apiKey === null || row.apiKey === ""
        ? null
        : cipher.decrypt(row.apiKey),
    baseUrl: row.baseUrl,
    model: row.model,
    provider: normalizeProvider(row.provider),
  };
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
): ModelSettingsStoreContract {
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
              set: {
                baseUrl,
                model,
                provider,
                ...(storedApiKey === undefined ? {} : { apiKey: storedApiKey }),
              },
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
  };
}
