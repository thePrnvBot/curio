import { Effect } from "effect";
import { z } from "zod";

import type { CurioRuntime } from "../composition/runtime";
import { createSlidingWindowLimiter } from "../infrastructure/rate-limiter";
import { ModelSettingsStore } from "../services/model-settings-store";
import { resolveProviderCredential } from "./model-settings-credential";
import {
  protectedProcedure,
  respondBadRequest,
  respondInternalError,
  router,
  enforceRateLimit,
} from "./trpc";

const providerInputSchema = z.object({
  apiKey: z.string().min(20).max(300).optional().nullable(),
  baseUrl: z.url().max(2000).optional().nullable(),
  model: z.string().min(1).max(200),
  provider: z.enum(["openai", "openai-compatible"]),
});

/**
 * The validated `set` input. A provider choice must be coherent: the fixed
 * OpenAI provider ignores no base URL — silently dropping one would leave
 * the saved settings telling a different story than the dashboard showed —
 * and a custom endpoint cannot be saved without its base URL.
 */
export const providerInputWithValidation = providerInputSchema.superRefine(
  (input, refineContext) => {
    if (input.provider === "openai-compatible" && !input.baseUrl) {
      refineContext.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "A base URL is required for the OpenAI-compatible provider (e.g. https://api.example.com/v1)",
        path: ["baseUrl"],
      });
    }
    if (input.provider === "openai" && input.baseUrl) {
      refineContext.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "The fixed OpenAI provider does not use a custom base URL. Remove the base URL, or switch to the OpenAI-compatible provider.",
        path: ["baseUrl"],
      });
    }
  }
);

/** The model-settings store fails with exactly this domain error. */
const modelSettingsErrorMapping = Effect.catchTags({
  ModelOperationFailed: respondInternalError,
});

/** Settings saves are rare; the window only stops runaway clients. */
const modelSettingsMutationLimiter = createSlidingWindowLimiter({
  limit: 30,
  windowMs: 60_000,
});

/**
 * The stored API key is a bearer credential: it is only ever needed on the
 * server to build the model. Never send it back over the wire, even to the
 * user who owns it - a stolen session (or any XSS) must not reveal it.
 */
export function withoutApiKey<T extends { readonly apiKey: string | null }>(
  settings: T
): Omit<T, "apiKey"> & { readonly hasApiKey: boolean } {
  const { apiKey, ...publicSettings } = settings;
  return { ...publicSettings, hasApiKey: apiKey !== null && apiKey !== "" };
}

export function createModelSettingsRouter(runtime: CurioRuntime) {
  return router({
    get: protectedProcedure.query(({ ctx }) =>
      runtime.runPromise(
        Effect.gen(function* getModelSettings() {
          const modelSettingsStore = yield* ModelSettingsStore;
          const settings = yield* modelSettingsStore.getUserModelSettings(
            ctx.session.user.id
          );
          return settings === null ? null : withoutApiKey(settings);
        }).pipe(modelSettingsErrorMapping)
      )
    ),

    set: protectedProcedure
      .input(providerInputWithValidation)
      .mutation(({ ctx, input }) => {
        enforceRateLimit(modelSettingsMutationLimiter(ctx.session.user.id));
        return runtime.runPromise(
          Effect.gen(function* setModelSettings() {
            const modelSettingsStore = yield* ModelSettingsStore;
            // undefined preserves the saved key; null clears it. The input
            // schema rejects empty strings, so "" never silently clears.
            const apiKey =
              input.apiKey === null || input.apiKey === undefined
                ? input.apiKey
                : input.apiKey.trim();
            const existingSettings =
              input.apiKey === undefined
                ? yield* modelSettingsStore.getUserModelSettings(
                    ctx.session.user.id
                  )
                : null;
            const credential = resolveProviderCredential({
              apiKey,
              baseUrl: input.baseUrl ?? null,
              existingSettings,
              provider: input.provider,
            });
            if (!credential.ok) {
              // Fail before writing: a custom endpoint without a usable key
              // must never fall back to the deployment key at chat time.
              return yield* Effect.fail(credential.error);
            }
            const settings = yield* modelSettingsStore.setUserModelSettings({
              apiKey,
              // The input refine guarantees the fixed OpenAI provider never
              // carries a base URL, so nothing is silently dropped here.
              baseUrl: input.baseUrl ?? null,
              model: input.model,
              provider: input.provider,
              userId: ctx.session.user.id,
            });
            return withoutApiKey(settings);
          }).pipe(
            Effect.catchTag("ModelCredentialRequired", respondBadRequest),
            modelSettingsErrorMapping
          )
        );
      }),

    clear: protectedProcedure.mutation(({ ctx }) => {
      enforceRateLimit(modelSettingsMutationLimiter(ctx.session.user.id));
      return runtime.runPromise(
        Effect.gen(function* clearModelSettings() {
          const modelSettingsStore = yield* ModelSettingsStore;
          yield* modelSettingsStore.clearUserModelSettings(ctx.session.user.id);
          return { restoredDefault: true };
        }).pipe(modelSettingsErrorMapping)
      );
    }),
  });
}
