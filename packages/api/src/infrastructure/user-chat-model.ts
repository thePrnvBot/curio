import { Effect } from "effect";
import { z } from "zod";

import { ModelCredentialRequired } from "../domain/model-credential-required";
import {
  createOpenAiCompatibleLanguageModel,
  createOpenAiLanguageModel,
} from "./chat-model-factory";
import type { WrappableLanguageModel } from "./usage-tracking";

const compatibleCredentialsSchema = z.object({
  apiKey: z.string().refine((value) => value.trim() !== ""),
  baseUrl: z.string().refine((value) => value.trim() !== ""),
});

export interface OpenAiChatModelConfig {
  readonly model: string;
  readonly provider: "openai";
  /** Personal key; null falls back to the fixed OpenAI deployment key. */
  readonly apiKey: string | null;
  /** Gateways that route per conversation receive the chat id under this
   * header, making saved-settings models behave exactly like the server
   * default. */
  readonly sessionHeaderName: string;
}

export interface OpenAiCompatibleChatModelConfig {
  readonly model: string;
  readonly provider: "openai-compatible";
  /**
   * Never nullable: a compatible endpoint is user-controlled, so the caller
   * must fail with ModelCredentialRequired before building the model.
   */
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly sessionHeaderName: string;
}

export type UserChatModelConfig =
  | OpenAiChatModelConfig
  | OpenAiCompatibleChatModelConfig;

export interface ServerFallbacks {
  /** Only the fixed OpenAI provider may use the deployment key. */
  readonly serverOpenAiApiKey: string;
}

/**
 * Builds the LanguageModel for the saved provider choice as an Effect, so
 * the credential guard surfaces as a typed failure instead of a throw: a
 * thrown ModelCredentialRequired inside a gen would become a defect and
 * answer 500 instead of the actionable 400.
 *
 * The discriminated config makes a credential-less compatible endpoint
 * unrepresentable, and the runtime guard fails closed for values that
 * bypassed the type (persisted rows written before validation, untyped
 * callers). Server fallbacks are only accepted by the fixed OpenAI
 * overload, so the compatible branch has no deployment-key parameter at
 * all.
 */
export function createUserChatModel(
  settings: OpenAiChatModelConfig,
  chatId: string,
  fallbacks: ServerFallbacks
): Effect.Effect<WrappableLanguageModel>;
export function createUserChatModel(
  settings: OpenAiCompatibleChatModelConfig,
  chatId: string
): Effect.Effect<WrappableLanguageModel, ModelCredentialRequired>;
export function createUserChatModel(
  settings: UserChatModelConfig,
  chatId: string,
  fallbacks?: ServerFallbacks
) {
  if (settings.provider === "openai") {
    if (fallbacks === undefined) {
      return Effect.die(
        new Error("The fixed OpenAI provider requires server fallbacks")
      );
    }

    const modelEffect: Effect.Effect<
      WrappableLanguageModel,
      ModelCredentialRequired
    > =
      Effect.sync(() =>
        createOpenAiLanguageModel({
          apiKey: settings.apiKey ?? fallbacks.serverOpenAiApiKey,
          headers: { [settings.sessionHeaderName]: chatId },
          modelId: settings.model,
        })
      );

    return modelEffect;
  }

  const compatibleCredentials = compatibleCredentialsSchema.safeParse(settings);

  if (!compatibleCredentials.success) {
    const parsedBaseUrl = z.string().safeParse(settings.baseUrl);

    return Effect.fail(
      new ModelCredentialRequired({
        baseUrl: parsedBaseUrl.success ? parsedBaseUrl.data : "",
        provider: settings.provider,
      })
    );
  }

  return Effect.sync(() =>
    createOpenAiCompatibleLanguageModel({
      apiKey: settings.apiKey,
      baseURL: settings.baseUrl,
      headers: { [settings.sessionHeaderName]: chatId },
      modelId: settings.model,
    })
  );
}
