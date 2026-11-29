import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import {
  CHAT_TITLE_MAX_LENGTH,
  deriveFallbackChatTitle,
  UNTITLED_CHAT_TITLE,
} from "./chat-title";

function userMessage(text: string): Pick<UIMessage, "role" | "parts"> {
  return { parts: [{ text, type: "text" }], role: "user" };
}

describe("deriveFallbackChatTitle", () => {
  it("uses the first user message text", () => {
    expect(
      deriveFallbackChatTitle([
        userMessage("Teach me about resolvers"),
        { parts: [], role: "assistant" },
      ])
    ).toBe("Teach me about resolvers");
  });

  it("normalizes whitespace to single spaces", () => {
    expect(
      deriveFallbackChatTitle([userMessage("  Teach   me\nabout\nresolvers  ")])
    ).toBe("Teach me about resolvers");
  });

  it("truncates long titles to the cap with an ellipsis", () => {
    const longText = "x".repeat(CHAT_TITLE_MAX_LENGTH + 10);
    const title = deriveFallbackChatTitle([userMessage(longText)]);

    expect(title).toHaveLength(CHAT_TITLE_MAX_LENGTH);
    expect(title.endsWith("...")).toBe(true);
    expect(title.slice(0, -3)).toBe("x".repeat(CHAT_TITLE_MAX_LENGTH - 3));
  });

  it("keeps a title exactly at the cap untruncated", () => {
    const edgeText = "y".repeat(CHAT_TITLE_MAX_LENGTH);
    expect(deriveFallbackChatTitle([userMessage(edgeText)])).toBe(edgeText);
  });

  it("falls back to the untitled title without a user message", () => {
    expect(deriveFallbackChatTitle([{ parts: [], role: "assistant" }])).toBe(
      UNTITLED_CHAT_TITLE
    );
    expect(deriveFallbackChatTitle([])).toBe(UNTITLED_CHAT_TITLE);
  });

  it("falls back when the first user message has only whitespace text", () => {
    expect(deriveFallbackChatTitle([userMessage("   \n  ")])).toBe(
      UNTITLED_CHAT_TITLE
    );
  });

  it("skips earlier non-text parts to find the text", () => {
    expect(
      deriveFallbackChatTitle([
        {
          parts: [
            { mediaType: "image/png", type: "file", url: "data:..." },
            { text: "Explain this screenshot", type: "text" },
          ],
          role: "user",
        },
      ])
    ).toBe("Explain this screenshot");
  });
});
