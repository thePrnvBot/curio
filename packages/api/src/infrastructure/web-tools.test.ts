import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { DdgBlocked } from "./ddg-blocked";
import { ObscuraUnavailable } from "./obscura-unavailable";
import { WebReadFailed } from "./web-read-failed";
import { WebSearchFailed } from "./web-search-failed";
import {
  createWebTools,
  WEB_READ_TOOL_NAME,
  WEB_SEARCH_TOOL_NAME,
} from "./web-tools";

// The tool layer maps Effect failures into model-visible payloads; the search
// and reader effects themselves are stubbed so every branch is reachable.
const mocks = vi.hoisted(() => ({
  duckDuckGoSearchEffect: vi.fn(),
  webPageReadEffect: vi.fn(),
}));

vi.mock("./web-search", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    duckDuckGoSearchEffect: mocks.duckDuckGoSearchEffect,
  };
});

vi.mock("./web-reader", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, webPageReadEffect: mocks.webPageReadEffect };
});

interface ExecutableTool {
  readonly execute: (input: Record<string, unknown>) => Promise<unknown>;
}

function toolExecute(
  tools: ReturnType<typeof createWebTools>,
  name: string
): (input: Record<string, unknown>) => Promise<unknown> {
  const tool = tools[name] as unknown as ExecutableTool;
  expect(tool?.execute).toBeTypeOf("function");
  return tool.execute;
}

describe("createWebTools", () => {
  it("returns both tools in the set", () => {
    const tools = createWebTools();
    expect(tools).toHaveProperty(WEB_SEARCH_TOOL_NAME);
    expect(tools).toHaveProperty(WEB_READ_TOOL_NAME);
  });

  describe("web_search", () => {
    it("returns the results payload on success", async () => {
      mocks.duckDuckGoSearchEffect.mockReturnValue(
        Effect.succeed({
          blocked: false,
          results: [
            {
              snippet: "A hands-on walkthrough.",
              title: "Drizzle relations",
              url: "https://example.com/drizzle",
            },
          ],
        })
      );
      const search = toolExecute(createWebTools(), WEB_SEARCH_TOOL_NAME);

      await expect(search({ query: "drizzle relations" })).resolves.toEqual({
        blocked: false,
        results: [
          {
            snippet: "A hands-on walkthrough.",
            title: "Drizzle relations",
            url: "https://example.com/drizzle",
          },
        ],
      });
      expect(mocks.duckDuckGoSearchEffect).toHaveBeenCalledWith(
        "drizzle relations",
        5,
        "any"
      );
    });

    it("maps an anti-bot block to a self-serve note, not an error", async () => {
      mocks.duckDuckGoSearchEffect.mockReturnValue(
        Effect.fail(new DdgBlocked({ query: "drizzle relations" }))
      );
      const search = toolExecute(createWebTools(), WEB_SEARCH_TOOL_NAME);

      await expect(search({ query: "drizzle relations" })).resolves.toEqual({
        blocked: true,
        note: "DuckDuckGo temporarily blocked the request. Answer from your own knowledge or try again shortly with a different phrasing.",
        results: [],
      });
    });

    it("maps a search failure to a payload with the reason", async () => {
      mocks.duckDuckGoSearchEffect.mockReturnValue(
        Effect.fail(
          new WebSearchFailed({
            cause: new Error("network down"),
            operation: "request the results page",
          })
        )
      );
      const search = toolExecute(createWebTools(), WEB_SEARCH_TOOL_NAME);

      await expect(search({ query: "drizzle" })).resolves.toEqual({
        blocked: false,
        error:
          "Web search failed while request the results page: Error: network down",
        results: [],
      });
    });
  });

  describe("web_read", () => {
    it("returns the rendered page on success", async () => {
      mocks.webPageReadEffect.mockReturnValue(
        Effect.succeed({
          markdown: "# Drizzle relations\n\nAssociations made easy.",
          note: "Page text was truncated; read again with a narrower source if key details are missing.",
          truncated: true,
          url: "https://example.com/drizzle",
        })
      );
      const read = toolExecute(createWebTools(), WEB_READ_TOOL_NAME);

      await expect(
        read({ url: "https://example.com/drizzle" })
      ).resolves.toEqual({
        markdown: "# Drizzle relations\n\nAssociations made easy.",
        note: "Page text was truncated; read again with a narrower source if key details are missing.",
        truncated: true,
        url: "https://example.com/drizzle",
      });
    });

    it("maps a blocked or non-public url to a payload explaining the refusal", async () => {
      mocks.webPageReadEffect.mockReturnValue(
        Effect.fail(
          new WebReadFailed({
            readFailureMessage: "Only public http(s) URLs can be read.",
          })
        )
      );
      const read = toolExecute(createWebTools(), WEB_READ_TOOL_NAME);

      await expect(
        read({ url: "http://169.254.169.254/latest/meta-data" })
      ).resolves.toEqual({
        error: "Only public http(s) URLs can be read.",
        url: "http://169.254.169.254/latest/meta-data",
      });
    });

    it("maps a missing Obscura binary to an install hint payload", async () => {
      mocks.webPageReadEffect.mockReturnValue(
        Effect.fail(
          new ObscuraUnavailable({
            message: "Obscura binary was not found (obscura: not found)",
          })
        )
      );
      const read = toolExecute(createWebTools(), WEB_READ_TOOL_NAME);

      await expect(read({ url: "https://example.com/docs" })).resolves.toEqual({
        error:
          "Obscura binary was not found (obscura: not found). The Obscura binary is not installed; ask the operator to install it (https://docs.obscura.sh) or rely on search snippets only.",
        url: "https://example.com/docs",
      });
    });
  });
});
