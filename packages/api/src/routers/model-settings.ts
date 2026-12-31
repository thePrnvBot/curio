import { Effect } from "effect";
import { z } from "zod";

import type { CurioRuntime } from "../composition/runtime";
import { MODEL_PROVIDER_IDS } from "../domain/model-provider-registry";
import { ModelSettingsStore } from "../services/model-settings-store";
import { resolveProviderCredential } from "./model-settings-credential";
import { createMutationLimiter } from "./rate-limits";
import {
  createEffectRunner,
  enforceRateLimit,
  publicProcedure,
  respondBadRequest,
  respondInternalError,
  router,
} from "./trpc";

const providerInputSchema = z.object({
  apiKey: z.string().min(20).max(300).optional().nullable(),
  baseUrl: z.url().max(2000).optional().nullable(),
  model: z.string().min(1).max(200),
  provider: z.enum(MODEL_PROVIDER_IDS),
});

/**
 * The validated `set` input. A provider choice must be coherent: the fixed
 * OpenAI provider ignores no base URL — silently dropping one would leave
 * the saved settings telling a different story than the dashboard showed —
 * and a custom endpoint cannot be saved without its base URL.
 */
export const providerInputWithValidation = providerInputSchema.superRefine(
  (input, refineContext) => {
    if (
      input.provider === "openai-compatible" &&
      (input.baseUrl === null || input.baseUrl === undefined)
    ) {
      refineContext.addIssue({
        code: "custom",
        message:
          "A base URL is required for the OpenAI-compatible provider (e.g. https://api.example.com/v1)",
        path: ["baseUrl"],
      });
    }

    if (
      input.provider === "openai" &&
      input.baseUrl !== null &&
      input.baseUrl !== undefined
    ) {
      refineContext.addIssue({
        code: "custom",
        message:
          "The fixed OpenAI provider does not use a custom base URL. Remove the base URL, or switch to the OpenAI-compatible provider.",
        path: ["baseUrl"],
      });
    }
  }
);

const modelSettingsErrorMapping = Effect.catchTags({
  ModelOperationFailed: respondInternalError,
});

const modelSettingsMutationLimiter = createMutationLimiter();

/**
 * The stored API key is a bearer credential: it is only ever needed on the
 * server to build the model. Never send it back over the wire — a stolen
 * session (or any XSS) must not reveal it.
 */
export function withoutApiKey<T extends { readonly apiKey: string | null }>(
  settings: T
) {
  const { apiKey, ...publicSettings } = settings;

  return { ...publicSettings, hasApiKey: apiKey !== null && apiKey !== "" };
}

export function createModelSettingsRouter(runtime: CurioRuntime) {
  const run = createEffectRunner(runtime);

  return router({
    get: publicProcedure.query(async () =>
      await run(
        Effect.gen(function* getModelSettings() {
          const modelSettingsStore = yield* ModelSettingsStore;

          const settings = yield* modelSettingsStore.getModelSettings();

          return settings === null ? null : withoutApiKey(settings);
        }).pipe(modelSettingsErrorMapping)
      )
    ),

    set: publicProcedure
      .input(providerInputWithValidation)
      .mutation(async ({ input }) => {
        enforceRateLimit(modelSettingsMutationLimiter("local"));

        return await run(
          Effect.gen(function* setModelSettings() {
            const modelSettingsStore = yield* ModelSettingsStore;

            const apiKey =
              input.apiKey === null || input.apiKey === undefined
                ? input.apiKey
                : input.apiKey.trim();

            const existingSettings =
              input.apiKey === undefined
                ? yield* modelSettingsStore.getModelSettings()
                : null;

            const credential = resolveProviderCredential({
              apiKey,
              baseUrl: input.baseUrl ?? null,
              existingSettings,
              provider: input.provider,
            });

            if (!credential.ok) {
              return yield* Effect.fail(credential.error);
            }

            const settings = yield* modelSettingsStore.setModelSettings({
              apiKey,
              baseUrl: input.baseUrl ?? null,
              model: input.model,
              provider: input.provider,
            });

            return withoutApiKey(settings);
          }).pipe(
            Effect.catchTag("ModelCredentialRequired", respondBadRequest),
            modelSettingsErrorMapping
          )
        );
      }),

    clear: publicProcedure.mutation(async () => {
      enforceRateLimit(modelSettingsMutationLimiter("local"));

      return await run(
        Effect.gen(function* clearModelSettings() {
          const modelSettingsStore = yield* ModelSettingsStore;
          yield* modelSettingsStore.clearModelSettings();

          return { restoredDefault: true };
        }).pipe(modelSettingsErrorMapping)
      );
    }),
  });
}
