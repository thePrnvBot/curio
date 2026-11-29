import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { Effect } from "effect";

import type { ChatModelProviderContract } from "../services/chat-model-provider";

/**
 * Gateways that route requests per conversation (OpenCode Go expects this
 * header) receive the chat id under this header name. The server default
 * provider and per-user model builders share the constant so both routes
 * behave identically.
 */
export const OPENCODE_SESSION_HEADER_NAME = "x-opencode-session";

/** Cap on cached per-conversation model instances, so a long-lived server
 * cannot grow the map without bound. Configurable so tests can evict. */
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

/** Builds one OpenAI(-compatible) LanguageModel for a conversation-scoped session. */
function buildChatModel(
  config: OpenAiCompatibleProviderConfig,
  chatId: string
): LanguageModel {
  const sessionHeaders = config.sessionHeaderName
    ? { [config.sessionHeaderName]: chatId }
    : undefined;
  return config.protocol === "responses"
    ? createOpenAI({
        apiKey: config.apiKey,
        baseURL: config.baseUrl,
        ...(sessionHeaders ? { headers: sessionHeaders } : {}),
      })(config.modelId)
    : createOpenAICompatible({
        apiKey: config.apiKey,
        baseURL: config.baseUrl,
        ...(sessionHeaders ? { headers: sessionHeaders } : {}),
        includeUsage: true,
        name: config.providerName ?? "curio-openai-compatible",
        ...(config.supportsStructuredOutputs === undefined
          ? {}
          : { supportsStructuredOutputs: config.supportsStructuredOutputs }),
      }).chatModel(config.modelId);
}

export function createOpenAiCompatibleChatModelProvider(
  config: OpenAiCompatibleProviderConfig
): ChatModelProviderContract {
  const maxCachedChatModels =
    config.maxCachedChatModels ?? DEFAULT_MAX_CACHED_CHAT_MODELS;
  const chatModelCache = new Map<string, LanguageModel>();

  return {
    getChatModel: (chatId: string) =>
      Effect.sync(() => {
        const cachedChatModel = chatModelCache.get(chatId);
        if (cachedChatModel !== undefined) {
          // Refresh recency: re-inserting moves the chat to the back of
          // the map, so eviction by insertion order is LRU, not FIFO.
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
  };
}
