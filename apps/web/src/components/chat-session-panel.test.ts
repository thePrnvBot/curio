import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import {
  collectSessionEntries,
  extractMessageSessionEntries,
  getMessageSessionEntries,
} from "./chat-session-panel";

function linkEntries(messages: readonly UIMessage[]) {
  return collectSessionEntries(messages).filter(
    (entry) => entry.kind === "link"
  );
}

describe("collectSessionEntries link index", () => {
  it("collects links the user sent", () => {
    const messages: UIMessage[] = [
      {
        id: "user-1",
        parts: [
          {
            text: "Compare https://example.com/docs and https://example.com/docs.",
            type: "text",
          },
        ],
        role: "user",
      },
    ];
    const links = linkEntries(messages);
    expect(links).toHaveLength(1);
    expect(links[0]?.url).toBe("https://example.com/docs");
  });

  it("collects web_search results and web_read targets", () => {
    const messages: UIMessage[] = [
      {
        id: "assistant-1",
        parts: [
          {
            input: { query: "curio" },
            output: {
              results: [
                {
                  snippet: "snippet",
                  title: "Curio docs",
                  url: "https://docs.example.com/curio",
                },
              ],
            },
            state: "output-available",
            toolCallId: "search-1",
            type: "tool-web_search",
          },
          {
            input: { url: "https://read.example.com/page" },
            state: "input-available",
            toolCallId: "read-1",
            type: "tool-web_read",
          },
          {
            text: "Summary at https://summary.example.com/curio.",
            type: "text",
          },
        ],
        role: "assistant",
      },
    ];

    expect(linkEntries(messages).map((entry) => entry.url)).toEqual([
      "https://docs.example.com/curio",
      "https://read.example.com/page",
      "https://summary.example.com/curio",
    ]);
  });

  it("deduplicates source citations and prose links by URL", () => {
    const messages: UIMessage[] = [
      {
        id: "assistant-2",
        parts: [
          {
            sourceId: "source-1",
            title: "Curio",
            type: "source-url",
            url: "https://curio.example.com",
          },
          { text: "See https://curio.example.com", type: "text" },
        ],
        role: "assistant",
      },
    ];

    const links = linkEntries(messages);
    expect(links).toHaveLength(1);
    expect(links[0]?.title).toBe("Curio");
  });

  it("ignores malformed and non-http links", () => {
    const messages: UIMessage[] = [
      {
        id: "user-2",
        parts: [
          {
            text: "Not links: ftp://example.com, https://, and localhost",
            type: "text",
          },
        ],
        role: "user",
      },
    ];
    expect(linkEntries(messages)).toHaveLength(0);
  });
});

describe("incremental session entries", () => {
  const baseMessage: UIMessage = {
    id: "user-1",
    parts: [{ text: "See https://example.com/a", type: "text" }],
    role: "user",
  };
  const streamingMessage: UIMessage = {
    id: "assistant-1",
    parts: [{ text: "Working… https://example.com/b", type: "text" }],
    role: "assistant",
  };

  it("extracts entries for a single message without cross-message dedupe", () => {
    const message: UIMessage = {
      id: "assistant-2",
      parts: [
        {
          text: "Twice https://example.com/dup and https://example.com/dup.",
          type: "text",
        },
        { text: "Once https://example.com/other", type: "text" },
      ],
      role: "assistant",
    };
    const entries = extractMessageSessionEntries(message);

    // The same URL twice in one message dedupes within the message.
    expect(
      entries.filter((entry) => entry.url === "https://example.com/dup")
    ).toHaveLength(1);
    expect(entries.map((entry) => entry.url)).toEqual([
      "https://example.com/dup",
      "https://example.com/other",
    ]);
  });

  it("caches extraction by message identity", () => {
    const first = getMessageSessionEntries(baseMessage);
    const second = getMessageSessionEntries(baseMessage);

    expect(second).toBe(first);
  });

  it("re-extracts only when the message object is new, as per stream chunk", () => {
    const first = getMessageSessionEntries(baseMessage);
    // A streamed chunk replaces the trailing message object wholesale; the
    // earlier message keeps its identity and its cached entries.
    const firstAgain = getMessageSessionEntries(baseMessage);
    const streamed = getMessageSessionEntries(streamingMessage);
    const streamedClone = getMessageSessionEntries({ ...streamingMessage });

    expect(firstAgain).toBe(first);
    expect(streamed).not.toBe(first);
    expect(streamedClone).not.toBe(streamed);
  });

  it("merges per-message entries with cross-message dedupe", () => {
    const messages: UIMessage[] = [
      baseMessage,
      {
        id: "assistant-3",
        parts: [
          {
            text: "Again https://example.com/a plus https://example.com/c",
            type: "text",
          },
        ],
        role: "assistant",
      },
    ];

    const urls = collectSessionEntries(messages)
      .filter((entry) => entry.kind === "link")
      .map((entry) => entry.url);

    expect(urls).toEqual(["https://example.com/a", "https://example.com/c"]);
  });
});
