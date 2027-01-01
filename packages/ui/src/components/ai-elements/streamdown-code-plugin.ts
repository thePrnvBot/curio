import type { CodeHighlighterPlugin } from "streamdown";

import {
  HIGHLIGHT_LANGUAGES,
  highlightCode,
  isHighlightableLanguage,
} from "../../lib/ai-elements/code-highlighter";
import type { TokenizedCode } from "../../lib/ai-elements/code-highlighter";

const toDarkResult = (result: TokenizedCode) => ({
  ...result,
  bg: "var(--background)",
  fg: "var(--foreground)",
});

export const streamdownCodePlugin: CodeHighlighterPlugin = {
  getSupportedLanguages: () => [...HIGHLIGHT_LANGUAGES],
  getThemes: () => ["one-light", "github-dark"],
  highlight: (options, callback) => {
    const result = highlightCode(
      options.code,
      options.language,
      callback === undefined
        ? undefined
        : (highlighted) => {
            callback(toDarkResult(highlighted));
          }
    );

    return result === null ? null : toDarkResult(result);
  },
  name: "shiki",
  supportsLanguage: (language) => isHighlightableLanguage(language),
  type: "code-highlighter",
};
