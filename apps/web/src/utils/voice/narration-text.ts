
const FENCED_CODE_PATTERN = /```[\w-]*[ \t]*\n?(?<code>[\s\S]*?)```/gu;
const INLINE_CODE_PATTERN = /`(?<code>[^`\n]+)`/gu;
const IMAGE_PATTERN = /!\[(?<alt>[^\]]*)\]\([^)]*\)/gu;
const LINK_PATTERN = /\[(?<label>[^\]]+)\]\([^)]*\)/gu;
const AUTOLINK_PATTERN = /<(?:https?|mailto):[^>\s]+>/gu;
const URL_PATTERN = /\bhttps?:\/\/\S+/giu;
const HTML_TAG_PATTERN = /<\/?[A-Za-z][^>\n]*>/gu;

const TABLE_SEPARATOR_PATTERN =
  /^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-{3,}:?[ \t]*)+\|?[ \t]*$/gmu;

const HORIZONTAL_RULE_PATTERN =
  /^[ \t]{0,3}(?<mark>[-*_])(?:[ \t]*\k<mark>){2,}[ \t]*$/gmu;

const HEADING_PATTERN = /^[ \t]{0,3}#{1,6}[ \t]+/gmu;
const BLOCKQUOTE_PATTERN = /^[ \t]{0,3}>[ \t]?/gmu;
const LIST_MARKER_PATTERN = /^[ \t]{0,6}(?:[-*+]|\d{1,2}[.)])[ \t]+/gmu;

const SYMBOL_WORDS: readonly (readonly [RegExp, string])[] = [
  [/!==|≠/gu, " does not equal "],
  [/[=]{3}/gu, " strictly equals "],
  [/[=]{2}/gu, " equals "],
  [/!=/gu, " does not equal "],
  [/<=|≤/gu, " less than or equal to "],
  [/>=|≥/gu, " greater than or equal to "],
  [/[=]>/gu, " arrow "],
  [/->/gu, " arrow "],
  [/<-/gu, " from "],
  [/↔/gu, " to and from "],
  [/→/gu, " to "],
  [/←/gu, " from "],
  [/\+\+/gu, " plus plus "],
  [/--/gu, " minus minus "],
  [/\+=/gu, " plus equals "],
  [/-=/gu, " minus equals "],
  [/\*=/gu, " times equals "],
  [/\/=/gu, " divided by equals "],
  [/\?\?/gu, " or "],
  [/\?\./gu, " "],
  [/&&/gu, " and "],
  [/\|\|/gu, " or "],
];

function normalizeSymbols(input: string) {
  let text = input;
  text = text.replaceAll(/(?<=[A-Za-z0-9_$])\.(?=[A-Za-z_$])/gu, " ");
  text = text.replaceAll(/(?<=\d)_+(?=\d)/gu, "");
  text = text.replaceAll(/_+/gu, " ");
  text = text.replaceAll(
    /\$(?<amount>\d[\d,]*(?:\.\d+)?)/gu,
    "$<amount> dollars"
  );
  text = text.replaceAll(/\$(?=[A-Za-z_])/gu, "");
  text = text.replaceAll(/-{3,}/gu, " ");

  for (const [pattern, replacement] of SYMBOL_WORDS) {
    text = text.replaceAll(pattern, replacement);
  }

  text = text.replaceAll(/\bC#/gu, "C sharp");
  text = text.replaceAll(/\bF#/gu, "F sharp");
  text = text.replaceAll(
    /(?<left>\w) < (?<right>\w)/gu,
    "$<left> less than $<right>"
  );
  text = text.replaceAll(
    /(?<left>\w) > (?<right>\w)/gu,
    "$<left> greater than $<right>"
  );
  text = text.replaceAll(/#(?=\d)/gu, " number ");
  text = text.replaceAll("#", " ");
  text = text.replaceAll("%", " percent ");
  text = text.replaceAll("&", " and ");
  text = text.replaceAll("|", " or ");
  text = text.replaceAll("@", " at ");
  text = text.replaceAll("$", " ");
  text = text.replaceAll(/[\\/{}[\]()<>~^`]/gu, " ");
  text = text.replaceAll(/(?<!\d):(?!\d)/gu, ", ");
  text = text.replaceAll(";", ". ");
  text = text.replaceAll(/(?<prefix>^|\s)-(?=\d)/gu, "$<prefix> minus ");
  text = text.replaceAll(/(?<![\w])-(?![\w])/gu, " ");
  text = text.replaceAll(/(?<=[A-Za-z0-9])-(?=[A-Za-z0-9])/gu, " ");
  text = text.replaceAll("+", " plus ");
  text = text.replaceAll(/[=]/gu, " equals ");
  text = text.replaceAll("*", " times ");
  text = text.replaceAll(/[‘’]/gu, "'");
  text = text.replaceAll(/[“”]/gu, '"');
  text = text.replaceAll(/[«»]/gu, " ");
  text = text.replaceAll(/[•·]/gu, ", ");
  text = text.replaceAll(/[—–]/gu, ", ");
  text = text.replaceAll("…", ".");
  text = text.replaceAll("×", " times ");
  text = text.replaceAll("÷", " divided by ");
  text = text.replaceAll(/[\p{Extended_Pictographic}\uFE0F]/gu, " ");

  return text;
}

function speakableCode(code: string) {
  return normalizeSymbols(
    code
      .replaceAll(/\r\n?/gu, "\n")
      .replaceAll(/\n+/gu, ", ")
      .replaceAll(/(?<name>[A-Za-z_$][\w$]*)\(\)/gu, "$<name>")
      .replaceAll(/[()[\]{}]/gu, " ")
  ).trim();
}

function stripMarkdownEmphasis(text: string) {
  let result = text;
  result = result.replaceAll(/\*\*|__|~~/gu, "");
  result = result.replaceAll(
    /(?<prefix>^|[\s(["'])\*(?<content>[^*\n]+)\*(?=$|[\s)\]"',.;:!?])/gmu,
    "$<prefix>$<content>"
  );
  result = result.replaceAll(
    /(?<prefix>^|[\s(["'])_(?<content>[^_\n]+)_(?=$|[\s)\]"',.;:!?])/gmu,
    "$<prefix>$<content>"
  );
  result = result.replaceAll(/[*~]/gu, "");
  result = result.replaceAll(/(?<=\d)_+(?=\d)/gu, "");
  result = result.replaceAll("_", " ");

  return result;
}

function cleanSpokenText(text: string) {
  const cleaned = text
    .replaceAll(/\s+/gu, " ")
    .replaceAll(/\s+(?<mark>[,.;:!?])/gu, "$<mark>")
    .replaceAll(/(?<mark>[,;:])\s*\k<mark>+/gu, "$<mark>")
    .replaceAll(/\.{2,}/gu, ".")
    .replaceAll(/\s+(?<mark>[,.;:!?])/gu, "$<mark>")
    .replaceAll(/^[,;:.!?\s]+/gu, "")
    .trim();

  return /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : "";
}

/**
 * Converts one narration sentence (or a short multi-line block) into text the
 * Kokoro phonemizer reads like a person. Returns an empty string when nothing
 * pronounceable remains, so callers can skip synthesis entirely.
 */
export function toSpokenNarration(text: string) {
  let spoken = text
    .replaceAll(/\r\n?/gu, "\n")
    .replaceAll(/[\u200B-\u200D\uFEFF]/gu, "");

  spoken = spoken.replaceAll(/\be\.g\./giu, "for example");
  spoken = spoken.replaceAll(/\bi\.e\./giu, "that is");

  spoken = spoken.replaceAll(
    FENCED_CODE_PATTERN,
    (_match: string, code: string) => ` ${speakableCode(code)} `
  );
  spoken = spoken.replaceAll(IMAGE_PATTERN, "$<alt>");
  spoken = spoken.replaceAll(LINK_PATTERN, "$<label>");
  spoken = spoken.replaceAll(AUTOLINK_PATTERN, " ");
  spoken = spoken.replaceAll(URL_PATTERN, " ");
  spoken = spoken.replaceAll(HTML_TAG_PATTERN, " ");
  spoken = spoken.replaceAll(TABLE_SEPARATOR_PATTERN, " ");
  spoken = spoken.replaceAll(HORIZONTAL_RULE_PATTERN, ". ");
  spoken = spoken.replaceAll(HEADING_PATTERN, "");
  spoken = spoken.replaceAll(BLOCKQUOTE_PATTERN, "");
  spoken = spoken.replaceAll(LIST_MARKER_PATTERN, "");
  spoken = spoken.replaceAll(
    INLINE_CODE_PATTERN,
    (_match: string, code: string) => ` ${speakableCode(code)} `
  );

  return cleanSpokenText(normalizeSymbols(stripMarkdownEmphasis(spoken)));
}
