import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OpenAiCompatibleProviderConfig } from "./openai-chat-model-provider";
import { createOpenAiCompatibleChatModelProvider } from "./openai-chat-model-provider";

const sdkMocks = vi.hoisted(() => ({
  createOpenAICompatible: vi.fn(),
}));

vi.mock("@ai-sdk/openai-compatible", () => ({
  createOpenAICompatible: sdkMocks.createOpenAICompatible,
}));

const SESSION_HEADER = "x-opencode-session";

/** Distinct instance per build, so the test can tell cache entries apart. */
const chatModelFactory = vi.fn(() => ({ modelId: "compatible-model" }));

function buildProvider(
  overrides: Partial<OpenAiCompatibleProviderConfig> = {}
): ReturnType<typeof createOpenAiCompatibleChatModelProvider> {
  return createOpenAiCompatibleChatModelProvider({
    apiKey: "sk-test-key",
    baseUrl: "https://gateway.example.com/v1",
    modelId: "test-model",
    sessionHeaderName: SESSION_HEADER,
    ...overrides,
  });
}

const modelFor = (
  provider: ReturnType<typeof createOpenAiCompatibleChatModelProvider>,
  chatId: string
): Promise<unknown> => Effect.runPromise(provider.getChatModel(chatId));

beforeEach(() => {
  vi.clearAllMocks();
  sdkMocks.createOpenAICompatible.mockReturnValue({
    chatModel: chatModelFactory,
  });
});

describe("createOpenAiCompatibleChatModelProvider chat model cache", () => {
  it("returns the cached model for the same chat", async () => {
    const provider = buildProvider();

    const first = await modelFor(provider, "chat-1");
    const second = await modelFor(provider, "chat-1");

    expect(second).toBe(first);
    expect(chatModelFactory).toHaveBeenCalledTimes(1);
  });

  it("builds a separate model per chat", async () => {
    const provider = buildProvider();

    const first = await modelFor(provider, "chat-1");
    const second = await modelFor(provider, "chat-2");

    expect(second).not.toBe(first);
    expect(chatModelFactory).toHaveBeenCalledTimes(2);
    expect(sdkMocks.createOpenAICompatible).toHaveBeenNthCalledWith(2, {
      apiKey: "sk-test-key",
      baseURL: "https://gateway.example.com/v1",
      headers: { [SESSION_HEADER]: "chat-2" },
      includeUsage: true,
      name: "curio-openai-compatible",
      supportsStructuredOutputs: undefined,
    });
  });

  it("evicts the least recently used chat, not the oldest insertion", async () => {
    const provider = buildProvider({ maxCachedChatModels: 2 });

    const chatOneModel = await modelFor(provider, "chat-1");
    await modelFor(provider, "chat-2");
    // Refresh chat-1: under FIFO it would be the eviction victim next.
    expect(await modelFor(provider, "chat-1")).toBe(chatOneModel);

    // The cache is full, so chat-2 (least recently used) is evicted.
    await modelFor(provider, "chat-3");

    expect(await modelFor(provider, "chat-1")).toBe(chatOneModel);
    expect(chatModelFactory).toHaveBeenCalledTimes(3);
  });

  it("rebuilds an evicted chat instead of returning a stale model", async () => {
    const provider = buildProvider({ maxCachedChatModels: 1 });

    const firstChatTwoModel = await modelFor(provider, "chat-2");
    // Filling the cache with another chat evicts chat-2.
    await modelFor(provider, "chat-3");

    const rebuiltChatTwoModel = await modelFor(provider, "chat-2");
    expect(rebuiltChatTwoModel).not.toBe(firstChatTwoModel);
    expect(chatModelFactory).toHaveBeenCalledTimes(3);
  });
});
