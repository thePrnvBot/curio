import type { Database } from "@curio/db";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  createDrizzleModelSettingsStore,
  resolveStoredApiKey,
} from "./drizzle-model-settings-store";

/** Plain-object cipher: the store test cares about the decision, not the
 * encryption. */
const cipher = {
  decrypt: (storedValue: string) => `plain:${storedValue}`,
  encrypt: (plainText: string) => `enc:${plainText}`,
};

interface UpsertCapture {
  readonly inserted: Record<string, unknown>;
  readonly conflictSet: Record<string, unknown>;
}

interface Row {
  readonly apiKey: string | null;
  readonly baseUrl: string | null;
  readonly model: string;
  readonly provider: string;
}

/** A drizzle-shaped fake: enough chain surface for the store's two reads and
 * one upsert, recording what the upsert actually writes. */
function fakeDatabase(row: Row | null): {
  readonly database: Database;
  readonly upserts: UpsertCapture[];
} {
  const upserts: UpsertCapture[] = [];
  const database = {
    delete: () => ({ where: () => Promise.resolve() }),
    insert: () => ({
      values: (inserted: Record<string, unknown>) => ({
        onConflictDoUpdate: (conflict: { set: Record<string, unknown> }) => {
          upserts.push({ conflictSet: conflict.set, inserted });
          return {
            returning: () => Promise.resolve(row === null ? [] : [row]),
          };
        },
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve(row === null ? [] : [row]),
        }),
      }),
    }),
  } as unknown as Database;
  return { database, upserts };
}

describe("resolveStoredApiKey", () => {
  it("preserves the stored key when apiKey is undefined", () => {
    expect(resolveStoredApiKey(undefined, cipher)).toBeUndefined();
  });

  it("clears the stored key for null and empty strings", () => {
    expect(resolveStoredApiKey(null, cipher)).toBeNull();
    expect(resolveStoredApiKey("", cipher)).toBeNull();
  });

  it("encrypts and replaces for any other value", () => {
    expect(resolveStoredApiKey("sk-live-key", cipher)).toBe("enc:sk-live-key");
  });
});

describe("createDrizzleModelSettingsStore", () => {
  const baseInput = {
    baseUrl: "https://gateway.example.com/v1",
    model: "test-model",
    provider: "openai-compatible" as const,
    userId: "user-1",
  };

  const storedRow = {
    apiKey: "enc:sk-live-key",
    baseUrl: "https://gateway.example.com/v1",
    model: "test-model",
    provider: "openai-compatible",
  };

  it("keeps the stored key on conflict when the input preserves it", async () => {
    const { database, upserts } = fakeDatabase(storedRow);
    const store = createDrizzleModelSettingsStore(database, cipher);

    await Effect.runPromise(
      store.setUserModelSettings({ ...baseInput, apiKey: undefined })
    );

    expect(upserts).toHaveLength(1);
    expect(upserts[0]?.conflictSet).not.toHaveProperty("apiKey");
  });

  it("clears the stored key on conflict when the input nulls it", async () => {
    const { database, upserts } = fakeDatabase(storedRow);
    const store = createDrizzleModelSettingsStore(database, cipher);

    await Effect.runPromise(
      store.setUserModelSettings({ ...baseInput, apiKey: null })
    );

    expect(upserts[0]?.conflictSet).toEqual({
      apiKey: null,
      baseUrl: baseInput.baseUrl,
      model: baseInput.model,
      provider: baseInput.provider,
    });
  });

  it("replaces the stored key with its encrypted form on conflict", async () => {
    const { database, upserts } = fakeDatabase(storedRow);
    const store = createDrizzleModelSettingsStore(database, cipher);

    await Effect.runPromise(
      store.setUserModelSettings({ ...baseInput, apiKey: "sk-new-key" })
    );

    expect(upserts[0]?.conflictSet).toEqual({
      apiKey: "enc:sk-new-key",
      baseUrl: baseInput.baseUrl,
      model: baseInput.model,
      provider: baseInput.provider,
    });
  });

  it("returns the decrypted settings record from the upserted row", async () => {
    const { database } = fakeDatabase(storedRow);
    const store = createDrizzleModelSettingsStore(database, cipher);

    const record = await Effect.runPromise(
      store.setUserModelSettings({ ...baseInput, apiKey: "sk-new-key" })
    );

    expect(record).toEqual({
      apiKey: "plain:enc:sk-live-key",
      baseUrl: storedRow.baseUrl,
      model: storedRow.model,
      provider: "openai-compatible",
    });
  });

  it("answers null when the user has no stored settings", async () => {
    const { database } = fakeDatabase(null);
    const store = createDrizzleModelSettingsStore(database, cipher);

    await expect(
      Effect.runPromise(store.getUserModelSettings("user-1"))
    ).resolves.toBeNull();
  });

  it("reads a stored row back as a redaction-ready record", async () => {
    const { database } = fakeDatabase(storedRow);
    const store = createDrizzleModelSettingsStore(database, cipher);

    await expect(
      Effect.runPromise(store.getUserModelSettings("user-1"))
    ).resolves.toEqual({
      apiKey: "plain:enc:sk-live-key",
      baseUrl: storedRow.baseUrl,
      model: storedRow.model,
      provider: "openai-compatible",
    });
  });

  it("treats an empty-string key and unknown providers as degraded values", async () => {
    const { database } = fakeDatabase({
      apiKey: "",
      baseUrl: null,
      model: "groq-llama",
      provider: "groq",
    });
    const store = createDrizzleModelSettingsStore(database, cipher);

    await expect(
      Effect.runPromise(store.getUserModelSettings("user-1"))
    ).resolves.toEqual({
      apiKey: null,
      baseUrl: null,
      model: "groq-llama",
      provider: "openai-compatible",
    });
  });
});
