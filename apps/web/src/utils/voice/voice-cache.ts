
import { Effect } from "effect";
import { z } from "zod";

export type VoiceProviderId = "kokoro-web-v2";

/** How the narration engine picks its compute device. WebGPU has no portable
 * way to address a device by name, so `auto` / `high-performance` / `low-power`
 * are the only GPU selectors and `wasm` forces the CPU engine. */
export type VoiceGpuPreference =
  | "auto"
  | "high-performance"
  | "low-power"
  | "wasm";

export const VOICE_GPU_PREFERENCES: readonly VoiceGpuPreference[] = [
  "auto",
  "high-performance",
  "low-power",
  "wasm",
];

export interface VoicePreferences {
  readonly enabled: boolean;
  readonly gpuPreference: VoiceGpuPreference;
  readonly speed: number;
  readonly voiceId: string;
}

const VOICE_PREFERENCES_KEY = "curio-voice-preferences";

/** Defaults are conservative: narration is OFF until the learner opts in.
 * High performance preserves the previous behaviour of steering WebGPU to a
 * discrete adapter when the machine has one. */
export const DEFAULT_VOICE_PREFERENCES: VoicePreferences = {
  enabled: false,
  gpuPreference: "high-performance",
  speed: 1,
  voiceId: "af_heart",
};

const voiceGpuPreferenceSchema = z.enum([
  "auto",
  "high-performance",
  "low-power",
  "wasm",
]);

const storedVoicePreferencesSchema = z
  .object({
    enabled: z.boolean().catch(DEFAULT_VOICE_PREFERENCES.enabled),
    gpuPreference: voiceGpuPreferenceSchema.catch(
      DEFAULT_VOICE_PREFERENCES.gpuPreference
    ),
    speed: z
      .number()
      .positive()
      .catch(DEFAULT_VOICE_PREFERENCES.speed),
    voiceId: z
      .string()
      .min(1)
      .catch(DEFAULT_VOICE_PREFERENCES.voiceId),
  })
  .catch(DEFAULT_VOICE_PREFERENCES);

/** Persisted values are untrusted: anything outside the closed set falls back
 * to the default instead of reaching `requestAdapter`. */
export function readVoicePreferences() {
  if (typeof window === "undefined") {
    return DEFAULT_VOICE_PREFERENCES;
  }

  const rawJson = window.localStorage.getItem(VOICE_PREFERENCES_KEY);

  if (rawJson === null) {
    return DEFAULT_VOICE_PREFERENCES;
  }

  try {
    const parsed: unknown = JSON.parse(rawJson);
    const preferences = storedVoicePreferencesSchema.safeParse(parsed);

    return preferences.success ? preferences.data : DEFAULT_VOICE_PREFERENCES;
  } catch {
    return DEFAULT_VOICE_PREFERENCES;
  }
}

const preferenceListeners = new Set<() => void>();

export function saveVoicePreferences(preferences: VoicePreferences) {
  window.localStorage.setItem(
    VOICE_PREFERENCES_KEY,
    JSON.stringify(preferences)
  );

  for (const listener of preferenceListeners) {
    listener();
  }
}

export function subscribeToVoicePreferences(listener: () => void) {
  preferenceListeners.add(listener);

  return () => {
    preferenceListeners.delete(listener);
  };
}


export interface CachedUtterance {
  readonly createdAt: number;
  readonly durationMs: number;
  readonly key: string;
  readonly sampleRate: number;
  readonly textHash: string;
  /** 16-bit PCM WAV bytes. */
  readonly wav: ArrayBuffer;
}

export class VoiceCacheFailedError extends Error {
  readonly _tag = "VoiceCacheFailedError";

  constructor(params: { message: string }) {
    super(params.message);
    this.name = "VoiceCacheFailedError";
  }
}

const CACHE_DB_NAME = "curio-voice";
const CACHE_STORE_NAME = "utterances";
const CACHE_MAX_ENTRIES = 500;

let cachedDatabase: IDBDatabase | null = null;
let cachedDatabasePromise: Promise<IDBDatabase> | null = null;

const cachedUtteranceSchema = z.object({
  createdAt: z.number(),
  durationMs: z.number(),
  key: z.string(),
  sampleRate: z.number(),
  textHash: z.string(),
  wav: z.instanceof(ArrayBuffer),
});

async function openDatabase() {
  if (cachedDatabase !== null) {
    return cachedDatabase;
  }

  if (cachedDatabasePromise !== null) {
    return await cachedDatabasePromise;
  }

  // oxlint-disable-next-line promise/avoid-new -- IndexedDB is callback-based; wrapping the request is the only bridge
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(CACHE_DB_NAME, 1);
    request.addEventListener("upgradeneeded", () => {
      const database = request.result;

      if (!database.objectStoreNames.contains(CACHE_STORE_NAME)) {
        database.createObjectStore(CACHE_STORE_NAME, { keyPath: "key" });
      }
    });
    request.addEventListener("error", () => {
      reject(
        new VoiceCacheFailedError({
          message: request.error?.message ?? "failed to open cache",
        })
      );
    });
    request.addEventListener("success", () => {
      const database = request.result;
      cachedDatabase = database;
      database.addEventListener("versionchange", () => {
        database.close();
        cachedDatabase = null;
        cachedDatabasePromise = null;
      });
      resolve(database);
    });
  });

  cachedDatabasePromise = pending;
  void (async () => {
    try {
      await pending;
    } catch {
      cachedDatabasePromise = null;
    }
  })();

  return await pending;
}

function openVoiceCache() {
  return Effect.tryPromise({
    catch: (cause) =>
      cause instanceof VoiceCacheFailedError
        ? cause
        : new VoiceCacheFailedError({
            message:
              cause instanceof Error ? cause.message : "failed to open cache",
          }),
    try: openDatabase,
  });
}

async function cacheRequest<T>(request: IDBRequest<T>) {
  return await Effect.runPromise(
    Effect.callback<T, VoiceCacheFailedError>((resume) => {
      request.addEventListener(
        "error",
        () => {
          resume(
            Effect.fail(
              new VoiceCacheFailedError({
                message: request.error?.message ?? "cache request failed",
              })
            )
          );
        },
        { once: true }
      );
      request.addEventListener(
        "success",
        () => {
          resume(Effect.succeed(request.result));
        },
        { once: true }
      );
    })
  );
}

async function cacheTransaction(transaction: IDBTransaction) {
  await Effect.runPromise(
    // oxlint-disable-next-line typescript/no-invalid-void-type
    Effect.callback<void, VoiceCacheFailedError>((resume) => {
      transaction.addEventListener(
        "abort",
        () => {
          resume(
            Effect.fail(
              new VoiceCacheFailedError({
                message:
                  transaction.error?.message ?? "cache operation aborted",
              })
            )
          );
        },
        { once: true }
      );
      transaction.addEventListener(
        "error",
        () => {
          resume(
            Effect.fail(
              new VoiceCacheFailedError({
                message: transaction.error?.message ?? "cache operation failed",
              })
            )
          );
        },
        { once: true }
      );
      transaction.addEventListener(
        "complete",
        () => {
          resume(Effect.void);
        },
        { once: true }
      );
    })
  );
}

const MAX_MEMOIZED_CACHE_KEYS = 2000;
const cacheKeyMemo = new Map<string, Promise<string>>();

async function computeUtteranceCacheKey(
  providerId: string,
  text: string,
  preferences: { readonly speed: number; readonly voiceId: string }
) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );

  const hash = new Uint8Array(digest).toHex();

  const { speed, voiceId } = preferences;

  return `${providerId}:${voiceId}:${speed}:${hash}`;
}

/**
 * Hashing the same sentence repeatedly is pure waste: a whole-lesson prefill
 * probes every line several times (playback, prefetch, counters). Results are
 * memoised per (provider, voice, speed, text) and the promise is shared so
 * concurrent callers do not compute the same digest twice.
 */
export async function utteranceCacheKey(
  providerId: string,
  text: string,
  preferences: { readonly speed: number; readonly voiceId: string }
) {
  const memoKey = `${providerId}\u0000${preferences.voiceId}\u0000${preferences.speed}\u0000${text}`;
  const memoized = cacheKeyMemo.get(memoKey);

  if (memoized !== undefined) {
    return await memoized;
  }

  const computed = computeUtteranceCacheKey(providerId, text, preferences);
  cacheKeyMemo.set(memoKey, computed);

  if (cacheKeyMemo.size > MAX_MEMOIZED_CACHE_KEYS) {
    const oldestKey = cacheKeyMemo.keys().next().value;

    if (oldestKey !== undefined) {
      cacheKeyMemo.delete(oldestKey);
    }
  }

  void (async () => {
    try {
      await computed;
    } catch {
      cacheKeyMemo.delete(memoKey);
    }
  })();

  return await computed;
}

/** Returns the cached WAV for a key, or null on a miss. */
export function readCachedUtterance(key: string) {
  return Effect.gen(function* readUtterance() {
    const database = yield* openVoiceCache();
    const transaction = database.transaction(CACHE_STORE_NAME, "readonly");

    const record = yield* Effect.tryPromise({
      catch: (cause) =>
        cause instanceof VoiceCacheFailedError
          ? cause
          : new VoiceCacheFailedError({
              message:
                cause instanceof Error ? cause.message : "cache read failed",
            }),
      try: async () =>
        await cacheRequest<unknown>(
          transaction.objectStore(CACHE_STORE_NAME).get(key)
        ),
    });

    const parsedRecord = cachedUtteranceSchema.optional().safeParse(record);

    return parsedRecord.success ? (parsedRecord.data ?? null) : null;
  });
}

/**
 * Batch cache probe used by the "N/M lines ready" counter and prefetch guards:
 * one transaction + `getAllKeys()` instead of one database round-trip per
 * sentence.
 */
export function readCachedUtteranceKeys(keys: readonly string[]) {
  if (keys.length === 0) {
    return Effect.succeed(new Set<string>());
  }

  return Effect.gen(function* readUtteranceKeys() {
    const database = yield* openVoiceCache();

    const storedKeys = yield* Effect.tryPromise({
      catch: (cause) =>
        cause instanceof VoiceCacheFailedError
          ? cause
          : new VoiceCacheFailedError({
              message:
                cause instanceof Error ? cause.message : "cache keys failed",
            }),
      try: async () =>
        await cacheRequest<IDBValidKey[]>(
          database
            .transaction(CACHE_STORE_NAME, "readonly")
            .objectStore(CACHE_STORE_NAME)
            .getAllKeys()
        ),
    });

    const wanted = new Set(keys);

    return new Set(
      storedKeys.filter(
        (storedKey): storedKey is string =>
          typeof storedKey === "string" && wanted.has(storedKey)
      )
    );
  });
}

/** Selects precisely the records to evict, independently of IndexedDB key order. */
export function selectOldestUtteranceKeys(
  records: readonly Pick<CachedUtterance, "createdAt" | "key">[],
  deleteCount: number
) {
  if (deleteCount <= 0) {
    return [];
  }

  return records
    .toSorted((left, right) => {
      if (left.createdAt !== right.createdAt) {
        return left.createdAt - right.createdAt;
      }

      if (left.key === right.key) {
        return 0;
      }

      return left.key < right.key ? -1 : 1;
    })
    .slice(0, deleteCount)
    .map(({ key }) => key);
}

export function writeCachedUtterance(record: CachedUtterance) {
  return Effect.gen(function* writeUtterance() {
    const database = yield* openVoiceCache();
    const transaction = database.transaction(CACHE_STORE_NAME, "readwrite");
    transaction.objectStore(CACHE_STORE_NAME).put(record);
    yield* Effect.tryPromise({
      catch: (cause) =>
        cause instanceof VoiceCacheFailedError
          ? cause
          : new VoiceCacheFailedError({
              message:
                cause instanceof Error ? cause.message : "cache write failed",
            }),
      try: async () => {
        await cacheTransaction(transaction);
      },
    });

    const transactionCount = yield* Effect.tryPromise({
      catch: (cause) =>
        cause instanceof VoiceCacheFailedError
          ? cause
          : new VoiceCacheFailedError({
              message:
                cause instanceof Error ? cause.message : "cache count failed",
            }),
      try: async () =>
        await cacheRequest<number>(
          database
            .transaction(CACHE_STORE_NAME, "readonly")
            .objectStore(CACHE_STORE_NAME)
            .count()
        ),
    });

    if (transactionCount > CACHE_MAX_ENTRIES) {
      const pruneTransaction = database.transaction(
        CACHE_STORE_NAME,
        "readwrite"
      );

      const pruneStore = pruneTransaction.objectStore(CACHE_STORE_NAME);
      yield* Effect.tryPromise({
        catch: (cause) =>
          cause instanceof VoiceCacheFailedError
            ? cause
            : new VoiceCacheFailedError({
                message:
                  cause instanceof Error ? cause.message : "cache prune failed",
              }),
        try: async () => {
          const candidates: Pick<CachedUtterance, "createdAt" | "key">[] = [];
          // oxlint-disable-next-line promise/avoid-new
          await new Promise<void>((resolve, reject) => {
            const cursorRequest = pruneStore.openCursor();

            const finish = async (onComplete: () => void) => {
              try {
                await cacheTransaction(pruneTransaction);
                onComplete();
              } catch (error: unknown) {
                reject(
                  error instanceof VoiceCacheFailedError
                    ? error
                    : new VoiceCacheFailedError({
                        message:
                          error instanceof Error
                            ? error.message
                            : "cache prune failed",
                      })
                );
              }
            };

            cursorRequest.addEventListener("success", () => {
              const cursor = cursorRequest.result;

              if (cursor === null) {
                const keysToDelete = selectOldestUtteranceKeys(
                  candidates,
                  transactionCount - CACHE_MAX_ENTRIES
                );

                for (const key of keysToDelete) {
                  void pruneStore.delete(key);
                }

                void finish(resolve);

                return;
              }

              const parsedCandidate = cachedUtteranceSchema.safeParse(
                cursor.value
              );

              if (parsedCandidate.success) {
                candidates.push({
                  createdAt: parsedCandidate.data.createdAt,
                  key: parsedCandidate.data.key,
                });
              }

              cursor.continue();
            });
            cursorRequest.addEventListener(
              "error",
              () => {
                reject(
                  new VoiceCacheFailedError({
                    message:
                      cursorRequest.error?.message ?? "cache prune failed",
                  })
                );
              },
              { once: true }
            );
          });
        },
      });
    }
  });
}
