import { Effect } from "effect";

import { DdgBlocked } from "./ddg-blocked";
import { WebSearchFailed } from "./web-search-failed";

export { WEB_SEARCH_TOOL_NAME } from "../domain/tool-contracts";

export { DdgBlocked } from "./ddg-blocked";

export { WebSearchFailed } from "./web-search-failed";

export type SearchFreshness = "any" | "day" | "week" | "month" | "year";

export interface WebSearchResult {
  readonly snippet: string;
  readonly title: string;
  readonly url: string;
}

export interface DuckDuckGoSearchOutcome {
  readonly blocked: boolean;
  readonly results: readonly WebSearchResult[];
}

const DDG_HTML_URL = "https://html.duckduckgo.com/html";
const DDG_MAX_PAGES = 3;
const DDG_REQUEST_TIMEOUT_MS = 12_000;
const DDG_PAGE_DELAY: `${number} second` = "1 second";
const ANOMALY_MARK = "anomaly-modal__modal";

const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:120.0) Gecko/20100101 Firefox/120.0",
];

const pickUserAgent = () =>
  USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)] ??
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

export function decodeHtmlEntities(text: string) {
  return text
    .replaceAll("&#x27;", "'")
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&");
}

export function htmlToText(html: string) {
  return decodeHtmlEntities(html.replaceAll(/<[^>]*>/gu, "")).trim();
}

/** DDG wraps results in its own redirect; recover the destination URL. */
export function ddgHrefToUrl(href: string) {
  let candidate = decodeHtmlEntities(href.trim()).replace(/^\/\//u, "https://");

  if (candidate.startsWith("/l/?")) {
    candidate = `https://duckduckgo.com${candidate}`;
  }

  if (candidate.includes("uddg=")) {
    try {
      const unwrapped = new URL(candidate).searchParams.get("uddg");

      if (unwrapped !== null && unwrapped !== "") {
        return unwrapped;
      }
    } catch (error) {
      console.warn("Failed to unwrap DuckDuckGo redirect", error);
    }
  }

  return /^https?:\/\//iu.test(candidate) ? candidate : null;
}

/**
 * Parse one results page. Each result owns a `.result__a` anchor followed by
 * its own title and snippet, so splitting on that anchor keeps title/snippet
 * pairs together even where plain index-zipping would drift.
 */
export function parseDdgResults(html: string) {
  const resultChunks = html.split(/<a[^>]*class="result__a"/gu).slice(1);
  const results: WebSearchResult[] = [];
  const seenUrls = new Set<string>();

  for (const chunk of resultChunks) {
    const attributesEnd = chunk.indexOf(">");

    if (attributesEnd === -1) {
      continue;
    }

    const hrefMatch = /href="(?<href>[^"]*)"/u.exec(
      chunk.slice(0, attributesEnd)
    );

    const url = ddgHrefToUrl(hrefMatch?.groups?.href ?? "");

    if (url === null || seenUrls.has(url)) {
      continue;
    }

    const anchorEnd = chunk.indexOf("</a>", attributesEnd);

    if (anchorEnd === -1) {
      continue;
    }

    const title = htmlToText(chunk.slice(attributesEnd + 1, anchorEnd));

    if (title === "") {
      continue;
    }

    seenUrls.add(url);

    const snippet = htmlToText(
      /class="result__snippet"[^>]*>(?<snippet>[\s\S]*?)<\/a>/u.exec(chunk)
        ?.groups?.snippet ?? ""
    );

    results.push({ snippet, title, url });
  }

  return results;
}

/** Collect the "Next" form fields so pagination can be replayed as a POST. */
export function parseDdgNextPage(html: string) {
  const formPattern =
    /<form[^>]*action="\/html\/"[^>]*method="POST"[^>]*>(?<formData>[\s\S]*?)<\/form>/gu;

  for (const formMatch of html.matchAll(formPattern)) {
    const formData = formMatch.groups?.formData ?? "";

    if (!formData.includes("btn--alt")) {
      continue;
    }

    const nextPageParams = new URLSearchParams();

    for (const input of formData.matchAll(/<input[^>]*>/gu)) {
      const name = /name="(?<name>[^"]*)"/u.exec(input[0])?.groups?.name;
      const value = /value="(?<value>[^"]*)"/u.exec(input[0])?.groups?.value;

      if (name !== undefined && name !== "" && value !== undefined) {
        nextPageParams.set(name, value);
      }
    }

    return nextPageParams;
  }

  return null;
}

const requestDdgPage = (params: URLSearchParams, usePost: boolean) =>
  Effect.tryPromise({
    async try() {
      const requestInit: RequestInit = {
        headers: {
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.5",
          "User-Agent": pickUserAgent(),
        },
        signal: AbortSignal.timeout(DDG_REQUEST_TIMEOUT_MS),
      };

      if (usePost) {
        requestInit.body = params.toString();
        requestInit.method = "POST";
      }

      const response = await fetch(
        usePost ? DDG_HTML_URL : `${DDG_HTML_URL}?${params.toString()}`,
        requestInit
      );

      if (!response.ok) {
        throw new Error(`DuckDuckGo responded ${response.status}`);
      }

      return await response.text();
    },
    catch: (cause) =>
      new WebSearchFailed({ cause, operation: "request the results page" }),
  });

/** Search the public web: first page GETs up to `limit`, later pages POST the
 * replayed form one page at a time. Blocks surface as `DdgBlocked`. */
export const duckDuckGoSearchEffect = Effect.fn("web-search.duckDuckGo")(
  function* duckDuckGoSearchEffect(
    query: string,
    limit: number,
    freshness: SearchFreshness
  ) {
    const dateFilter = freshness === "any" ? null : freshness.slice(0, 1);

    const firstPageParams = new URLSearchParams({
      kp: "1",
      q: query,
    });

    if (dateFilter !== null) {
      firstPageParams.set("df", dateFilter);
    }

    let nextPageParams: URLSearchParams | null = firstPageParams;

    let usePost = false;

    const results: WebSearchResult[] = [];
    const seenUrls = new Set<string>();

    for (let pageFetched = 0; pageFetched < DDG_MAX_PAGES; pageFetched += 1) {
      if (results.length >= limit || nextPageParams === null) {
        break;
      }

      if (pageFetched > 0) {
        usePost = true;
        yield* Effect.sleep(DDG_PAGE_DELAY);
      }

      const html = yield* requestDdgPage(nextPageParams, usePost);

      if (html.includes(ANOMALY_MARK)) {
        return yield* Effect.fail(new DdgBlocked({ query }));
      }

      for (const result of parseDdgResults(html)) {
        if (seenUrls.has(result.url)) {
          continue;
        }

        seenUrls.add(result.url);
        results.push(result);
      }

      nextPageParams = parseDdgNextPage(html);
    }

    return {
      blocked: false,
      results: results.slice(0, limit).map((result) => {
        const { snippet, title, url } = result;

        return { snippet, title, url };
      }),
    };
  }
);
