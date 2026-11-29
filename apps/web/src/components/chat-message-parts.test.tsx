import type { UIMessage } from "ai";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  renderUserMessageParts,
  starterSuggestionsForChat,
  starterSuggestionsForRotation,
} from "./chat";

function renderUserMessage(message: UIMessage): string {
  return renderToStaticMarkup(<div>{renderUserMessageParts(message)}</div>);
}

describe("user message GitHub links", () => {
  it("renders a pasted repository link as an owner/repo chip", () => {
    const markup = renderUserMessage({
      id: "user-github",
      parts: [{ text: "https://github.com/vercel/next.js", type: "text" }],
      role: "user",
    });

    expect(markup).toContain('data-github-repo="vercel/next.js"');
    expect(markup).toContain(">vercel/next.js<");
    expect(markup).toContain('href="https://github.com/vercel/next.js"');
  });

  it("keeps non-repository links as links", () => {
    const markup = renderUserMessage({
      id: "user-link",
      parts: [{ text: "https://example.com/docs", type: "text" }],
      role: "user",
    });

    expect(markup).not.toContain("data-github-repo");
    expect(markup).toContain("https://example.com/docs");
  });
});

describe("user message attachments", () => {
  it("renders media on the user side without placeholder text", () => {
    const markup = renderUserMessage({
      id: "user-media",
      parts: [
        { text: "Sent with attachments", type: "text" },
        {
          filename: "photo.png",
          mediaType: "image/png",
          type: "file",
          url: "data:image/png;base64,AAAA",
        },
      ],
      role: "user",
    });

    expect(markup).toContain("<img");
    expect(markup).toContain("photo.png");
    expect(markup).not.toContain("Sent with attachments");
  });

  it("keeps a real caption next to the attachment", () => {
    const markup = renderUserMessage({
      id: "user-caption",
      parts: [
        { text: "What is wrong in this screenshot?", type: "text" },
        {
          filename: "shot.png",
          mediaType: "image/png",
          type: "file",
          url: "data:image/png;base64,AAAA",
        },
      ],
      role: "user",
    });

    expect(markup).toContain("What is wrong in this screenshot?");
    expect(markup).toContain("<img");
  });
});

describe("empty-state starter suggestions", () => {
  it("returns the pool slice for a rotation offset, wrapping at the end", () => {
    const fromTop = starterSuggestionsForRotation(0);
    expect(fromTop).toHaveLength(4);

    // Offsets wrap modulo the pool: rotation(10) is pool[10..11, 0..1].
    const fromLate = starterSuggestionsForRotation(10);
    expect(fromLate).toHaveLength(4);
    expect(fromLate[3]).toBe(fromTop[1]);
  });

  it("treats negative rotations as counting back from the end", () => {
    const fromTop = starterSuggestionsForRotation(0);
    expect(starterSuggestionsForRotation(-12)).toEqual(fromTop);
    // -2 wraps to offset 10, whose last entries mirror the pool's start.
    expect(starterSuggestionsForRotation(-2)[3]).toBe(fromTop[1]);
  });

  it("serves the same set to the same chat and a fresh set to a new chat", () => {
    const chatA = starterSuggestionsForChat("chat-a");
    const chatB = starterSuggestionsForChat("chat-b");

    expect(starterSuggestionsForChat("chat-a")).toEqual(chatA);
    // Ids one character apart land on different rotations.
    expect(chatB).not.toEqual(chatA);
    expect(chatB).toHaveLength(4);
  });
});
