import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { Effect } from "effect";

import type { ChatModelProviderContract } from "../services/chat-model-provider";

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

interface OpenAiProviderOptions {
  apiKey: string;
  baseURL: string;
  headers?: Record<string, string>;
}

interface OpenAiCompatibleProviderOptions {
  apiKey: string;
  baseURL: string;
  headers?: Record<string, string>;
  includeUsage: boolean;
  name: string;
  supportsStructuredOutputs?: boolean;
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
    const options: OpenAiProviderOptions = {
      apiKey: config.apiKey,
      baseURL: config.baseUrl,
    };

    if (sessionHeaders !== undefined) {
      options.headers = sessionHeaders;
    }

    return createOpenAI(options)(config.modelId);
  }

  const compatibleOptions: OpenAiCompatibleProviderOptions = {
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
    includeUsage: true,
    name: config.providerName ?? "curio-openai-compatible",
  };

  if (sessionHeaders !== undefined) {
    compatibleOptions.headers = sessionHeaders;
  }

  if (config.supportsStructuredOutputs !== undefined) {
    compatibleOptions.supportsStructuredOutputs =
      config.supportsStructuredOutputs;
  }

  return createOpenAICompatible(compatibleOptions).chatModel(config.modelId);
}

export function createOpenAiCompatibleChatModelProvider(
  config: OpenAiCompatibleProviderConfig
) {
  const maxCachedChatModels =
    config.maxCachedChatModels ?? DEFAULT_MAX_CACHED_CHAT_MODELS;

  const chatModelCache = new Map<string, LanguageModel>();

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
