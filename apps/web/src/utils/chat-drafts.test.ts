import { describe, expect, it } from "vitest";

import {
  composerDraftKey,
  consumePendingLandingPrompt,
  newChatDraftKey,
  pruneNewChatDrafts,
  readComposerDraft,
  stagePendingLandingPrompt,
  writeComposerDraft,
} from "./chat-drafts";
import type { DraftStorage } from "./chat-drafts";

function memoryStorage(initial: Record<string, string> = {}): DraftStorage & {
  readonly entries: Map<string, string>;
} {
  const entries = new Map(Object.entries(initial));
  return {
    entries,
    get length() {
      return entries.size;
    },
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => [...entries.keys()][index] ?? null,
    removeItem: (key) => {
      entries.delete(key);
    },
    setItem: (key, value) => {
      entries.set(key, value);
    },
  };
}

describe("composer drafts", () => {
  it("round-trips a draft under a prefixed key", () => {
    const storage = memoryStorage();
    writeComposerDraft("chat-1", "Explain recursion with a drawing", storage);

    expect(readComposerDraft("chat-1", storage)).toBe(
      "Explain recursion with a drawing"
    );
    expect(storage.entries.get(composerDraftKey("chat-1"))).toBe(
      "Explain recursion with a drawing"
    );
  });

  it("keeps drafts isolated per conversation", () => {
    const storage = memoryStorage();
    writeComposerDraft("chat-1", "first", storage);
    writeComposerDraft("chat-2", "second", storage);

    expect(readComposerDraft("chat-1", storage)).toBe("first");
    expect(readComposerDraft("chat-2", storage)).toBe("second");
    expect(readComposerDraft("chat-3", storage)).toBe("");
  });

  it("namespaces unsaved-chat drafts so new chats never share one", () => {
    const storage = memoryStorage();
    writeComposerDraft(newChatDraftKey("new-a"), "half-written", storage);
    writeComposerDraft(newChatDraftKey("new-b"), "", storage);

    expect(readComposerDraft(newChatDraftKey("new-a"), storage)).toBe(
      "half-written"
    );
    expect(readComposerDraft(newChatDraftKey("new-b"), storage)).toBe("");
    expect(readComposerDraft("new-a", storage)).toBe("");
  });

  it("clears the entry when the draft is emptied", () => {
    const storage = memoryStorage();
    writeComposerDraft("chat-1", "half-written", storage);
    writeComposerDraft("chat-1", "", storage);

    expect(storage.entries.has(composerDraftKey("chat-1"))).toBe(false);
    expect(readComposerDraft("chat-1", storage)).toBe("");
  });

  it("clamps oversized drafts instead of failing", () => {
    const storage = memoryStorage();
    writeComposerDraft("chat-1", "x".repeat(20_000), storage);

    expect(readComposerDraft("chat-1", storage)).toHaveLength(16_000);
  });

  it("degrades to an empty draft when storage throws", () => {
    const storage: DraftStorage = {
      length: 0,
      getItem: () => {
        throw new Error("blocked");
      },
      key: () => null,
      removeItem: () => {
        // No-op: only the throwing read/write paths matter here.
      },
      setItem: () => {
        throw new Error("quota");
      },
    };

    expect(readComposerDraft("chat-1", storage)).toBe("");
    expect(() => {
      writeComposerDraft("chat-1", "text", storage);
    }).not.toThrow();
  });

  it("treats a missing storage object as an empty draft", () => {
    expect(readComposerDraft("chat-1", null)).toBe("");
    expect(() => {
      writeComposerDraft("chat-1", "text", null);
    }).not.toThrow();
  });
});

describe("pruneNewChatDrafts", () => {
  it("removes other unsaved drafts and keeps the current one", () => {
    const storage = memoryStorage();
    writeComposerDraft(newChatDraftKey("new-a"), "abandoned", storage);
    writeComposerDraft(newChatDraftKey("new-b"), "current", storage);
    writeComposerDraft("chat-1", "persisted chat draft", storage);

    pruneNewChatDrafts("new-b", storage);

    expect(readComposerDraft(newChatDraftKey("new-a"), storage)).toBe("");
    expect(readComposerDraft(newChatDraftKey("new-b"), storage)).toBe(
      "current"
    );
    // Persisted-chat drafts live outside the new-chat namespace.
    expect(readComposerDraft("chat-1", storage)).toBe("persisted chat draft");
  });

  it("is a no-op on blocked or missing storage", () => {
    expect(() => {
      pruneNewChatDrafts("new-a", null);
    }).not.toThrow();
  });
});

describe("consumePendingLandingPrompt", () => {
  it("takes the staged prompt and clears the shared key", () => {
    const storage = memoryStorage({
      "curio:pending-prompt": "Teach me regular expressions",
    });

    expect(consumePendingLandingPrompt(storage)).toBe(
      "Teach me regular expressions"
    );
    expect(consumePendingLandingPrompt(storage)).toBeNull();
    expect(storage.entries.has("curio:pending-prompt")).toBe(false);
  });

  it("returns null for blank prompts and still clears the key", () => {
    const storage = memoryStorage({
      "curio:pending-prompt": "   ",
    });

    expect(consumePendingLandingPrompt(storage)).toBeNull();
    expect(storage.entries.has("curio:pending-prompt")).toBe(false);
  });

  it("returns null when nothing is staged or storage is missing", () => {
    expect(consumePendingLandingPrompt(memoryStorage())).toBeNull();
    expect(consumePendingLandingPrompt(null)).toBeNull();
  });
});

describe("stagePendingLandingPrompt", () => {
  it("stages a trimmed prompt that the chat side consumes once", () => {
    const storage = memoryStorage();

    stagePendingLandingPrompt("  How ray tracing works  ", storage);
    expect(consumePendingLandingPrompt(storage)).toBe("How ray tracing works");
    expect(consumePendingLandingPrompt(storage)).toBeNull();
  });

  it("ignores blank prompts and clamps oversized ones", () => {
    const storage = memoryStorage();
    stagePendingLandingPrompt("   ", storage);
    expect(storage.entries.size).toBe(0);

    stagePendingLandingPrompt("x".repeat(20_000), storage);
    expect(consumePendingLandingPrompt(storage)).toHaveLength(16_000);
  });

  it("degrades to a no-op on missing or throwing storage", () => {
    expect(() => {
      stagePendingLandingPrompt("anything", null);
    }).not.toThrow();
    const throwingStorage: DraftStorage = {
      length: 0,
      getItem: () => null,
      key: () => null,
      removeItem: () => {
        // No-op: the write path below is what throws.
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(() => {
      stagePendingLandingPrompt("anything", throwingStorage);
    }).not.toThrow();
  });
});
