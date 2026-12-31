import { Effect } from "effect";

import type { ChatModelProviderContract } from "../services/chat-model-provider";
import {
  createOpenAiCompatibleLanguageModel,
  createOpenAiLanguageModel,
} from "./chat-model-factory";

/**
 * Gateways that route requests per conversation (OpenCode Go expects this
 * header) receive the chat id under this header name. The server default
 * provider and saved-settings model builders share the constant so both
 * routes behave identically.
 */
export const OPENCODE_SESSION_HEADER_NAME = "x-opencode-session";

const DEFAULT_MAX_CACHED_CHAT_MODELS = 100;

export interface OpenAiCompatibleProviderConfig {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly modelId: string;
  /**
   * "chat-completions" hits `{baseUrl}/chat/completions` with the
   * OpenAI-compatible provider (GLM, Kimi, DeepSeek...); "responses" hits
   * `{baseUrl}/responses` with the official OpenAI provider (Grok, GPT...).
   */
  readonly protocol?: "chat-completions" | "responses";
  readonly providerName?: string;
  /**
   * Whether the gateway accepts JSON Schema `response_format` requests.
   * Defaults to false to match the OpenAI-compatible provider's behavior.
   */
  readonly supportsStructuredOutputs?: boolean;
  /**
   * Gateways that route requests per conversation receive the chat id under
   * this header; see {@link OPENCODE_SESSION_HEADER_NAME}.
   */
  readonly sessionHeaderName?: string;
  /** Test seam: cache ceiling for per-conversation models. */
  readonly maxCachedChatModels?: number;
}

function buildChatModel(
  config: OpenAiCompatibleProviderConfig,
  chatId: string
) {
  const sessionHeaders =
    config.sessionHeaderName !== undefined && config.sessionHeaderName !== ""
      ? { [config.sessionHeaderName]: chatId }
      : undefined;

  if (config.protocol === "responses") {
    return createOpenAiLanguageModel({
      apiKey: config.apiKey,
      baseURL: config.baseUrl,
      headers: sessionHeaders,
      modelId: config.modelId,
    });
  }

  return createOpenAiCompatibleLanguageModel({
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
    headers: sessionHeaders,
    modelId: config.modelId,
    name: config.providerName,
    supportsStructuredOutputs: config.supportsStructuredOutputs,
  });
}

export function createOpenAiCompatibleChatModelProvider(
  config: OpenAiCompatibleProviderConfig
) {
  const maxCachedChatModels =
    config.maxCachedChatModels ?? DEFAULT_MAX_CACHED_CHAT_MODELS;

  const chatModelCache = new Map<string, ReturnType<typeof buildChatModel>>();

  return {
    getChatModel: (chatId: string) =>
      Effect.sync(() => {
        const cachedChatModel = chatModelCache.get(chatId);

        if (cachedChatModel !== undefined) {
          chatModelCache.delete(chatId);
          chatModelCache.set(chatId, cachedChatModel);

          return cachedChatModel;
        }

        const chatModelForChat = buildChatModel(config, chatId);

        if (chatModelCache.size >= maxCachedChatModels) {
          const leastRecentlyUsedChatId = chatModelCache.keys().next().value;

          if (leastRecentlyUsedChatId !== undefined) {
            chatModelCache.delete(leastRecentlyUsedChatId);
          }
        }

        chatModelCache.set(chatId, chatModelForChat);

        return chatModelForChat;
      }),
  } satisfies ChatModelProviderContract;
}
