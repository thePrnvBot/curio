import { fnv1a32 } from "@curio/ui/lib/hash";
import type {
  BundledLanguage,
  HighlighterGeneric,
  LanguageInput,
  ThemedToken,
  ThemeInput,
} from "shiki";
import { createBundledHighlighter } from "shiki/core";
import { createOnigurumaEngine } from "shiki/engine/oniguruma";

const LANGUAGE_LOADERS = {
  bash: () => import("shiki/langs/bash.mjs").then((module) => module.default),
  c: () => import("shiki/langs/c.mjs").then((module) => module.default),
  cpp: () => import("shiki/langs/cpp.mjs").then((module) => module.default),
  csharp: () =>
    import("shiki/langs/csharp.mjs").then((module) => module.default),
  css: () => import("shiki/langs/css.mjs").then((module) => module.default),
  go: () => import("shiki/langs/go.mjs").then((module) => module.default),
  html: () => import("shiki/langs/html.mjs").then((module) => module.default),
  java: () => import("shiki/langs/java.mjs").then((module) => module.default),
  javascript: () =>
    import("shiki/langs/javascript.mjs").then((module) => module.default),
  json: () => import("shiki/langs/json.mjs").then((module) => module.default),
  jsx: () => import("shiki/langs/jsx.mjs").then((module) => module.default),
  markdown: () =>
    import("shiki/langs/markdown.mjs").then((module) => module.default),
  python: () =>
    import("shiki/langs/python.mjs").then((module) => module.default),
  rust: () => import("shiki/langs/rust.mjs").then((module) => module.default),
  sql: () => import("shiki/langs/sql.mjs").then((module) => module.default),
  tsx: () => import("shiki/langs/tsx.mjs").then((module) => module.default),
  typescript: () =>
    import("shiki/langs/typescript.mjs").then((module) => module.default),
  yaml: () => import("shiki/langs/yaml.mjs").then((module) => module.default),
} satisfies Record<string, LanguageInput>;

const THEME_LOADERS = {
  "github-dark": () =>
    import("shiki/themes/github-dark.mjs").then((module) => module.default),
  "one-light": () =>
    import("shiki/themes/one-light.mjs").then((module) => module.default),
} satisfies Record<string, ThemeInput>;

type SupportedLanguage = keyof typeof LANGUAGE_LOADERS;
type SupportedTheme = keyof typeof THEME_LOADERS;

const LANGUAGE_ALIASES: Record<string, SupportedLanguage> = {
  "c#": "csharp",
  "c++": "cpp",
  cjs: "javascript",
  cs: "csharp",
  golang: "go",
  htm: "html",
  js: "javascript",
  mjs: "javascript",
  py: "python",
  rs: "rust",
  sh: "bash",
  shell: "bash",
  ts: "typescript",
  yml: "yaml",
  zsh: "bash",
};

function resolveSupportedLanguage(
  language: string
): SupportedLanguage | undefined {
  const normalized = language.trim().toLowerCase();
  if (normalized in LANGUAGE_LOADERS) {
    return normalized as SupportedLanguage;
  }
  return LANGUAGE_ALIASES[normalized];
}

export const HIGHLIGHT_LANGUAGES = Object.keys(
  LANGUAGE_LOADERS
) as readonly SupportedLanguage[];

export function isHighlightableLanguage(language: string): boolean {
  return resolveSupportedLanguage(language) !== undefined;
}

const createCurioHighlighter = createBundledHighlighter<
  SupportedLanguage,
  SupportedTheme
>({
  engine: () => createOnigurumaEngine(import("shiki/wasm")),
  langs: LANGUAGE_LOADERS,
  themes: THEME_LOADERS,
});

export interface TokenizedCode {
  readonly tokens: ThemedToken[][];
  readonly fg: string;
  readonly bg: string;
}

const highlighterCache = new Map<
  SupportedLanguage,
  Promise<HighlighterGeneric<SupportedLanguage, SupportedTheme>>
>();
const MAX_CACHED_TOKEN_SETS = 60;
const tokensCache = new Map<string, TokenizedCode>();
const pendingHighlights = new Map<string, Promise<void>>();
const subscribers = new Map<string, Set<(result: TokenizedCode) => void>>();

export const getTokensCacheKey = (code: string, language: BundledLanguage) =>
  `${language}:${code.length}:${fnv1a32(code)}`;

export const getCachedTokens = (
  code: string,
  language: BundledLanguage
): TokenizedCode | undefined =>
  tokensCache.get(getTokensCacheKey(code, language));

const getHighlighter = (
  language: SupportedLanguage
): Promise<HighlighterGeneric<SupportedLanguage, SupportedTheme>> => {
  const cached = highlighterCache.get(language);
  if (cached !== undefined) {
    return cached;
  }
  const highlighterPromise = createCurioHighlighter({
    langs: [language],
    themes: ["one-light", "github-dark"],
  });
  highlighterCache.set(language, highlighterPromise);
  void highlighterPromise.catch(() => {
    if (highlighterCache.get(language) === highlighterPromise) {
      highlighterCache.delete(language);
    }
  });
  return highlighterPromise;
};

function cacheTokens(key: string, tokenized: TokenizedCode): void {
  tokensCache.delete(key);
  tokensCache.set(key, tokenized);
  if (tokensCache.size > MAX_CACHED_TOKEN_SETS) {
    const oldestKey = tokensCache.keys().next().value;
    if (oldestKey !== undefined) {
      tokensCache.delete(oldestKey);
    }
  }
}

export function createRawTokens(code: string): TokenizedCode {
  return {
    bg: "transparent",
    fg: "inherit",
    tokens: code.split("\n").map((line) =>
      line === ""
        ? []
        : [
            {
              color: "inherit",
              content: line,
            } as ThemedToken,
          ]
    ),
  };
}

export const highlightCode = (
  code: string,
  language: BundledLanguage,
  // oxlint-disable-next-line promise/prefer-await-to-callbacks -- Streamdown's highlighter contract is callback-based
  callback?: (result: TokenizedCode) => void
): TokenizedCode | null => {
  const tokensCacheKey = getTokensCacheKey(code, language);
  const cached = tokensCache.get(tokensCacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const supportedLanguage = resolveSupportedLanguage(language);
  if (supportedLanguage === undefined) {
    return null;
  }
  if (callback !== undefined) {
    const callbacks =
      subscribers.get(tokensCacheKey) ??
      new Set<(result: TokenizedCode) => void>();
    callbacks.add(callback);
    subscribers.set(tokensCacheKey, callbacks);
  }

  if (!pendingHighlights.has(tokensCacheKey)) {
    const pending = (async (): Promise<void> => {
      try {
        const highlighter = await getHighlighter(supportedLanguage);
        const result = highlighter.codeToTokens(code, {
          lang: supportedLanguage,
          themes: {
            dark: "github-dark",
            light: "one-light",
          },
        });
        const tokenized: TokenizedCode = {
          bg: result.bg ?? "transparent",
          fg: result.fg ?? "inherit",
          tokens: result.tokens,
        };
        cacheTokens(tokensCacheKey, tokenized);
        const callbacks = subscribers.get(tokensCacheKey);
        subscribers.delete(tokensCacheKey);
        if (callbacks !== undefined) {
          for (const subscriber of callbacks) {
            subscriber(tokenized);
          }
        }
      } catch (error: unknown) {
        console.error("Failed to highlight code:", error);
      } finally {
        pendingHighlights.delete(tokensCacheKey);
        subscribers.delete(tokensCacheKey);
      }
    })();
    pendingHighlights.set(tokensCacheKey, pending);
    void pending;
  }
  return null;
};

export type { BundledLanguage, ThemedToken };
