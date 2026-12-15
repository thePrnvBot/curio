import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearChatStopped,
  getChatInstance,
  getStreamingChatsSnapshot,
  getUnsavedChatId,
  markChatIdle,
  markChatStopped,
  markChatStreaming,
  resetChatRuntime,
  rotateUnsavedChatId,
  subscribeToChatActivity,
  subscribeToNewChat,
} from "./chat-runtime";
import { RUN_TAIL_CAP_SIGNAL } from "./chat-stream-signals";

interface MockChatInstance {
  readonly id: string;
  clearError: () => void;
  onFinish?: (() => void) | undefined;
  onError?: ((error: Error) => void) | undefined;
  resumeStream: ReturnType<typeof vi.fn>;
}

const { chatInstances } = vi.hoisted(() => ({
  chatInstances: [] as MockChatInstance[],
}));

vi.mock("@ai-sdk/react", () => ({
  Chat: class MockChat {
    // oxlint-disable-next-line eslint/class-methods-use-this -- test double mirrors the SDK's instance API
    clearError = (): void => {};
    readonly id: string;
    onFinish?: (() => void) | undefined;
    onError?: ((error: Error) => void) | undefined;
    resumeStream = vi.fn(() => Promise.resolve());
    constructor({
      id,
      onFinish,
      onError,
    }: {
      id: string;
      onFinish?: () => void;
      onError?: (error: Error) => void;
    }) {
      this.id = id;
      this.onFinish = onFinish;
      this.onError = onError;
      chatInstances.push(this);
    }
  },
}));

afterEach(() => {
  resetChatRuntime();
  chatInstances.length = 0;
  vi.useRealTimers();
});

describe("chat activity store", () => {
  it("emits once when the same streaming title is reported repeatedly", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToChatActivity(listener);

    markChatStreaming("chat-a", "Learning Rust");
    markChatStreaming("chat-a", "Learning Rust");
    markChatStreaming("chat-a", "Learning Rust");

    expect(listener).toHaveBeenCalledTimes(1);
    expect(getStreamingChatsSnapshot()).toEqual([
      { chatId: "chat-a", streaming: true, title: "Learning Rust" },
    ]);

    markChatIdle("chat-a");
    expect(getStreamingChatsSnapshot()).toEqual([]);
    unsubscribe();
  });

  it("defaults an empty title to a readable label", () => {
    markChatStreaming("chat-b", "");
    expect(getStreamingChatsSnapshot()[0]?.title).toBe("Untitled chat");
    markChatIdle("chat-b");
  });

  it("signals a fresh chat without navigation", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToNewChat(listener);
    window.dispatchEvent(new Event("curio:new-chat"));
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    window.dispatchEvent(new Event("curio:new-chat"));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("resetChatRuntime", () => {
  it("drops cached chat instances", () => {
    const first = getChatInstance("chat-a", []);
    resetChatRuntime();
    const second = getChatInstance("chat-a", []);
    expect(second).not.toBe(first);
  });

  it("clears streaming activity without dropping subscribers", () => {
    markChatStreaming("chat-a", "Learning Rust");
    const listener = vi.fn();
    const unsubscribe = subscribeToChatActivity(listener);

    resetChatRuntime();

    expect(getStreamingChatsSnapshot()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);

    markChatStreaming("chat-a", "Learning Go");
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getStreamingChatsSnapshot()).toEqual([
      { chatId: "chat-a", streaming: true, title: "Learning Go" },
    ]);

    unsubscribe();
  });
});

describe("unsaved chat identity", () => {
  it("keeps one identity until an explicit rotation", () => {
    const first = getUnsavedChatId();
    expect(getUnsavedChatId()).toBe(first);

    const rotated = rotateUnsavedChatId();
    expect(rotated).not.toBe(first);
    expect(getUnsavedChatId()).toBe(rotated);
  });

  it("starts a fresh identity after a runtime reset", () => {
    const first = getUnsavedChatId();
    resetChatRuntime();
    expect(getUnsavedChatId()).not.toBe(first);
  });
});

/** The mocked Chat exposes its constructor callbacks for these tests. */
function mockChatFor(chatId: string): MockChatInstance {
  return getChatInstance(chatId, []) as unknown as MockChatInstance;
}

describe("stream error reconnect", () => {
  it("retries a failed stream a bounded number of times", async () => {
    vi.useFakeTimers();
    const instance = mockChatFor("chat-retry");

    for (let attempt = 0; attempt < 6; attempt += 1) {
      instance.onError?.(new Error("fetch failed"));
      // oxlint-disable-next-line eslint/no-await-in-loop -- fake timers advance sequentially per attempt
      await vi.advanceTimersByTimeAsync(10_000);
    }

    // Three backoff slots exist; the fourth error and beyond do nothing.
    expect(instance.resumeStream).toHaveBeenCalledTimes(3);
  });

  it("reconnects after the tail-cap signal without consuming a retry", async () => {
    vi.useFakeTimers();
    const instance = mockChatFor("chat-cap");

    instance.onError?.(new Error(RUN_TAIL_CAP_SIGNAL));
    await vi.advanceTimersByTimeAsync(750);
    expect(instance.resumeStream).toHaveBeenCalledTimes(1);

    // A capped tail is a continuation, not a failure: every cap keeps
    // reconnecting even far beyond the failure retry budget.
    for (let cap = 0; cap < 5; cap += 1) {
      instance.onError?.(new Error(RUN_TAIL_CAP_SIGNAL));
      // oxlint-disable-next-line eslint/no-await-in-loop -- fake timers advance sequentially per cap
      await vi.advanceTimersByTimeAsync(750);
    }
    expect(instance.resumeStream).toHaveBeenCalledTimes(6);
  });

  it("still bounds real failures that follow capped tails", async () => {
    vi.useFakeTimers();
    const instance = mockChatFor("chat-mixed");

    instance.onError?.(new Error(RUN_TAIL_CAP_SIGNAL));
    await vi.advanceTimersByTimeAsync(750);
    instance.onError?.(new Error(RUN_TAIL_CAP_SIGNAL));
    await vi.advanceTimersByTimeAsync(750);
    expect(instance.resumeStream).toHaveBeenCalledTimes(2);

    for (let attempt = 0; attempt < 6; attempt += 1) {
      instance.onError?.(new Error("server exploded"));
      // oxlint-disable-next-line eslint/no-await-in-loop -- fake timers advance sequentially per attempt
      await vi.advanceTimersByTimeAsync(10_000);
    }

    expect(instance.resumeStream).toHaveBeenCalledTimes(5);
  });

  it("does not schedule a reconnect for a deliberate stop", async () => {
    vi.useFakeTimers();
    const instance = mockChatFor("chat-stopped");

    markChatStopped("chat-stopped");
    instance.onError?.(new Error("aborted"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(instance.resumeStream).not.toHaveBeenCalled();
  });

  it("cancels a pending reconnect when the runtime resets", async () => {
    vi.useFakeTimers();
    const instance = mockChatFor("chat-reset");

    instance.onError?.(new Error("fetch failed"));
    resetChatRuntime();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(instance.resumeStream).not.toHaveBeenCalled();
  });

  it("cancels a pending reconnect when the chat is stopped", async () => {
    vi.useFakeTimers();
    const instance = mockChatFor("chat-stop-pending");

    instance.onError?.(new Error("fetch failed"));
    markChatStopped("chat-stop-pending");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(instance.resumeStream).not.toHaveBeenCalled();
  });

  it("cancels a pending reconnect when a new turn starts", async () => {
    vi.useFakeTimers();
    const instance = mockChatFor("chat-new-turn");

    instance.onError?.(new Error("fetch failed"));
    clearChatStopped("chat-new-turn");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(instance.resumeStream).not.toHaveBeenCalled();
  });

  it("does not fire a stale timer against an evicted instance", async () => {
    vi.useFakeTimers();
    const instance = mockChatFor("chat-evicted");
    instance.onError?.(new Error("fetch failed"));

    // Fill the cache with twenty other conversations so the idle failed
    // chat is the first eviction candidate once the cap is exceeded.
    for (let index = 0; index < 20; index += 1) {
      getChatInstance(`chat-filler-${index}`, []);
    }
    await vi.advanceTimersByTimeAsync(10_000);
    expect(instance.resumeStream).not.toHaveBeenCalled();
  });
});
