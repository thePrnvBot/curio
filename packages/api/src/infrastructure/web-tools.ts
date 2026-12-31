import { tool } from "ai";
import type { ToolSet } from "ai";
import { Effect } from "effect";

import {
  WEB_READ_TOOL_NAME,
  WEB_SEARCH_TOOL_NAME,
  webReadToolInputSchema,
  webReadToolOutputSchema,
  webSearchToolInputSchema,
  webSearchToolOutputSchema,
} from "../domain/tool-contracts";
import { webPageReadEffect } from "./web-reader";
import { duckDuckGoSearchEffect } from "./web-search";

export {
  WEB_READ_TOOL_NAME,
  WEB_SEARCH_TOOL_NAME,
} from "../domain/tool-contracts";

const OBSCURA_INSTALL_HINT =
  ". The Obscura binary is not installed; ask the operator to install it (https://docs.obscura.sh) or rely on search snippets only.";

/** DDG search + Obscura read pair for the Director. */
export function createWebTools() {
  return {
    [WEB_SEARCH_TOOL_NAME]: tool({
      description:
        "Search the public web with DuckDuckGo. Returns titles, urls and short snippets ordered by relevance. " +
        "Use it when up-to-date or external facts matter, then use web_read on the most promising urls.",
      execute: async ({ freshness = "any", limit = 5, query }) =>
        webSearchToolOutputSchema.parse(
          await Effect.runPromise(
            duckDuckGoSearchEffect(query, limit, freshness).pipe(
              Effect.catchTags({
                DdgBlocked: () =>
                  Effect.succeed({
                    blocked: true,
                    note: "DuckDuckGo temporarily blocked the request. Answer from your own knowledge or try again shortly with a different phrasing.",
                    results: [],
                  }),
                WebSearchFailed: (failure) =>
                  Effect.succeed({
                    blocked: false,
                    error: failure.message,
                    results: [],
                  }),
              })
            )
          )
        ),
      inputSchema: webSearchToolInputSchema,
    }),
    [WEB_READ_TOOL_NAME]: tool({
      description:
        "Read a public web page and get its main content as clean markdown, rendered with a real browser engine (JavaScript included). " +
        "Use it on urls returned by web_search; never guess urls.",
      execute: async ({ selector, url }) =>
        webReadToolOutputSchema.parse(
          await Effect.runPromise(
            webPageReadEffect(url, selector).pipe(
              Effect.catchTags({
                ObscuraUnavailable: (failure) =>
                  Effect.succeed({
                    error: `${failure.message}${OBSCURA_INSTALL_HINT}`,
                    url,
                  }),
                WebReadFailed: (failure) =>
                  Effect.succeed({ error: failure.message, url }),
              })
            )
          )
        ),
      inputSchema: webReadToolInputSchema,
    }),
  } satisfies ToolSet;
}
