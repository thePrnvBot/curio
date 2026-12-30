import type { GuidedExplanationFocus } from "@curio/api/domain/course";


/** 1-based cursor target after normalization. */
export interface GuidedCodeCursorTarget {
  readonly line: number;
  readonly column: number;
  readonly length: number;
}

/** Resolved code spotlight: focused lines stay bright; cursor is optional. */
export interface GuidedCodeFocus {
  readonly lines: readonly number[];
  readonly cursor: GuidedCodeCursorTarget | null;
}

const CODE_WORD_PATTERN = /[A-Za-z_$][A-Za-z0-9_$]*/gu;
const BACKTICK_PATTERN = /`(?<token>[^`\n]+)`/gu;
const IDENTIFIER_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/u;
const WORD_CHARACTER_PATTERN = /[A-Za-z0-9_$]/u;

const CODE_CURSORED_STOPWORDS = new Set([
  "as",
  "at",
  "be",
  "by",
  "each",
  "for",
  "from",
  "goes",
  "has",
  "have",
  "how",
  "if",
  "in",
  "into",
  "is",
  "it",
  "its",
  "just",
  "like",
  "never",
  "not",
  "on",
  "only",
  "our",
  "over",
  "reads",
  "returns",
  "runs",
  "shows",
  "so",
  "steps",
  "stays",
  "the",
  "then",
  "this",
  "that",
  "to",
  "use",
  "uses",
  "using",
  "we",
  "when",
  "why",
  "with",
  "you",
  "your",
]);

const MAX_NARRATION_CANDIDATES = 80;

const MIN_CANDIDATE_LENGTH = 2;

const MAX_COLUMN_SNAP_DISTANCE = 24;

interface CodeWordRange {
  readonly column: number;
  readonly length: number;
  readonly word: string;
}

interface SourceWord {
  readonly column: number;
  readonly length: number;
  readonly line: number;
  readonly word: string;
}

interface NarrationCandidate {
  readonly backticked: boolean;
  readonly order: number;
  readonly text: string;
}

function isUsableNarrationToken(token: string, backticked: boolean) {
  return (
    token.length >= (backticked ? 1 : MIN_CANDIDATE_LENGTH) &&
    (backticked || !CODE_CURSORED_STOPWORDS.has(token.toLowerCase()))
  );
}

function maskLine(line: string, startsInBlockComment: boolean) {
  let text = "";
  let code = "";
  let index = 0;
  let openBlockComment = startsInBlockComment;
  let quote: "'" | '"' | "`" | null = null;
  let escaped = false;

  const maskRest = () => {
    const padding = " ".repeat(line.length - index);
    text += padding;
    code += padding;
    index = line.length;
  };

  while (index < line.length) {
    const character = line[index] ?? "";

    if (openBlockComment) {
      const commentEnd = line.indexOf("*/", index);

      if (commentEnd === -1) {
        maskRest();
      } else {
        const padding = " ".repeat(commentEnd + 2 - index);
        text += padding;
        code += padding;
        index = commentEnd + 2;
        openBlockComment = false;
      }

      continue;
    }

    if (quote !== null) {
      text += character;
      code += " ";

      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === quote) {
        quote = null;
      }

      index += 1;
      continue;
    }

    if (character === "/" && line[index + 1] === "/") {
      maskRest();
      continue;
    }

    if (character === "/" && line[index + 1] === "*") {
      openBlockComment = true;
      index += 2;
      text += "  ";
      code += "  ";
      continue;
    }

    const next = line[index + 1];

    if (
      character === "#" &&
      (next === undefined || /\s/u.test(next) || next === "!")
    ) {
      maskRest();
      continue;
    }

    if (character === "'" || character === '"' || character === "`") {
      quote = character;
      text += character;
      code += " ";
      index += 1;
      continue;
    }

    text += character;
    code += character;
    index += 1;
  }

  return { code, openBlockComment, text };
}

function maskSourceLines(lines: readonly string[]) {
  let openBlockComment = false;
  const codeLines: string[] = [];
  const textLines: string[] = [];

  for (const line of lines) {
    const {
      code,
      openBlockComment: nextOpenBlockComment,
      text,
    } = maskLine(line, openBlockComment);

    openBlockComment = nextOpenBlockComment;
    codeLines.push(code);
    textLines.push(text);
  }

  return { codeLines, textLines };
}

function codeLinesOf(source: string) {
  return source.split("\n");
}

function codeWordsOnLine(line: string) {
  const words: CodeWordRange[] = [];

  for (const match of line.matchAll(CODE_WORD_PATTERN)) {
    if (match.index === undefined) {
      continue;
    }

    words.push({
      column: match.index + 1,
      length: match[0].length,
      word: match[0],
    });
  }

  return words;
}

function firstIdentifierOnLine(line: string) {
  return codeWordsOnLine(line)[0] ?? null;
}

function wordAtColumn(line: string, column: number) {
  const words = codeWordsOnLine(line);

  if (words.length === 0) {
    return null;
  }

  const index = Math.max(0, column - 1);

  for (const word of words) {
    const start = word.column - 1;
    const end = start + word.length;

    if (index >= start && index < end) {
      return word;
    }
  }

  let nearest: CodeWordRange | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;

  for (const word of words) {
    const start = word.column - 1;
    const end = start + word.length;
    const distance = index < start ? start - index : index - end;

    if (distance < nearestDistance) {
      nearest = word;
      nearestDistance = distance;
    }
  }

  return nearestDistance <= MAX_COLUMN_SNAP_DISTANCE ? nearest : null;
}

function findRangeOnLine(line: string, token: string) {
  const lowerLine = line.toLowerCase();
  const lowerToken = token.toLowerCase();
  const identifier = IDENTIFIER_PATTERN.test(token);
  let from = 0;

  for (;;) {
    const index = lowerLine.indexOf(lowerToken, from);

    if (index === -1) {
      return null;
    }

    const before = index === 0 ? "" : (line[index - 1] ?? "");
    const after = line[index + token.length] ?? "";

    if (
      !identifier ||
      (!WORD_CHARACTER_PATTERN.test(before) &&
        !WORD_CHARACTER_PATTERN.test(after))
    ) {
      return {
        column: index + 1,
        length: token.length,
        word: line.slice(index, index + token.length),
      };
    }

    from = index + 1;
  }
}

function priorityLineNumbers(options: {
  readonly focusLines: readonly number[];
  readonly lineCount: number;
  readonly preferredLine: number | null;
}) {
  const ordered: number[] = [];
  const seen = new Set<number>();

  const add = (line: number) => {
    if (line >= 1 && line <= options.lineCount && !seen.has(line)) {
      seen.add(line);
      ordered.push(line);
    }
  };

  if (options.preferredLine !== null) {
    add(options.preferredLine);
  }

  for (const line of options.focusLines) {
    add(line);
  }

  for (let line = 1; line <= options.lineCount; line += 1) {
    add(line);
  }

  return ordered;
}

function findTokenCursor(options: {
  readonly codeLines: readonly string[];
  readonly orderedLines: readonly number[];
  readonly textLines: readonly string[];
  readonly token: string;
}) {
  const trimmed = options.token.trim();

  if (trimmed === "") {
    return null;
  }

  const withoutTicks = trimmed.replaceAll(/^`+|`+$/gu, "").trim();

  const variants =
    withoutTicks === trimmed ? [trimmed] : [trimmed, withoutTicks];

  const looksQuoted = /^["'`]|["'`]$/u.test(trimmed);

  const lineSets = looksQuoted
    ? [options.textLines, options.codeLines]
    : [options.codeLines, options.textLines];

  for (const lines of lineSets) {
    for (const variant of variants) {
      for (const lineNumber of options.orderedLines) {
        const line = lines[lineNumber - 1] ?? "";
        const range = findRangeOnLine(line, variant);

        if (range !== null) {
          return {
            column: range.column,
            length: range.length,
            line: lineNumber,
          };
        }
      }
    }
  }

  return null;
}

function sourceWordIndex(maskedLines: readonly string[]) {
  const words = new Map<string, SourceWord[]>();

  for (const [lineIndex, line] of maskedLines.entries()) {
    for (const word of codeWordsOnLine(line)) {
      const key = word.word.toLowerCase();
      const occurrences = words.get(key);

      const occurrence: SourceWord = {
        column: word.column,
        length: word.length,
        line: lineIndex + 1,
        word: word.word,
      };

      if (occurrences === undefined) {
        words.set(key, [occurrence]);
      } else {
        occurrences.push(occurrence);
      }
    }
  }

  return words;
}

function codeWordAtTarget(
  codeLines: readonly string[],
  target: GuidedCodeCursorTarget
) {
  const line = codeLines[target.line - 1] ?? "";
  const start = target.column - 1;
  const end = start + target.length;

  for (const word of codeWordsOnLine(line)) {
    const wordStart = word.column - 1;
    const wordEnd = wordStart + word.length;

    if (wordStart < end && wordEnd > start) {
      return word.word;
    }
  }

  return null;
}

function findWordMatch(
  text: string,
  words: ReadonlyMap<string, readonly SourceWord[]>,
  linePriority: ReadonlyMap<number, number>
) {
  const occurrences = words.get(text.toLowerCase());

  if (occurrences === undefined) {
    return null;
  }

  let best: SourceWord | null = null;
  let bestPriority = Number.POSITIVE_INFINITY;

  for (const word of occurrences) {
    const priority = linePriority.get(word.line) ?? Number.POSITIVE_INFINITY;

    if (priority < bestPriority) {
      best = word;
      bestPriority = priority;
    }
  }

  return best;
}

function narrationCandidates(narration: string) {
  const candidates: NarrationCandidate[] = [];
  const seen = new Set<string>();
  let order = 0;

  const push = (rawToken: string, backticked: boolean) => {
    const text = rawToken.trim();

    if (!isUsableNarrationToken(text, backticked)) {
      return;
    }

    const key = `${backticked ? "code" : "prose"}:${text.toLowerCase()}`;

    if (seen.has(key)) {
      return;
    }

    seen.add(key);
    candidates.push({ backticked, order, text });
    order += 1;
  };

  for (const match of narration.matchAll(BACKTICK_PATTERN)) {
    const content = match.groups?.token?.trim() ?? "";

    if (content === "") {
      continue;
    }

    push(content, true);

    for (const token of content.split(/[^A-Za-z0-9_$]+/u)) {
      push(token, true);
    }
  }

  const prose = narration.replaceAll(BACKTICK_PATTERN, " ");

  for (const token of prose.split(/[^A-Za-z0-9_$]+/u)) {
    push(token, false);
  }

  return candidates.slice(0, MAX_NARRATION_CANDIDATES);
}

function narrationMentionsWord(narration: string, word: string) {
  const lowerWord = word.toLowerCase();

  return narrationCandidates(narration).some(
    (candidate) => candidate.text.toLowerCase() === lowerWord
  );
}

function looksLikeCode(text: string) {
  return (
    /[A-Z_$]|\d/u.test(text) || /[a-z][A-Z]/u.test(text) || text.length >= 7
  );
}

function cursorFromNarration(options: {
  readonly codeLines: readonly string[];
  readonly focusedLines: readonly number[];
  readonly narration: string;
  readonly sourceLines: readonly string[];
  readonly textLines: readonly string[];
}) {
  const candidates = narrationCandidates(options.narration);

  if (candidates.length === 0) {
    return null;
  }

  const codeWords = sourceWordIndex(options.codeLines);
  const textWords = sourceWordIndex(options.textLines);

  const orderedLines = priorityLineNumbers({
    focusLines: options.focusedLines,
    lineCount: options.sourceLines.length,
    preferredLine: null,
  });

  const linePriority = new Map(
    orderedLines.map((line, index) => [line, index] as const)
  );

  const focusedLineSet = new Set(options.focusedLines);

  let best: { cursor: GuidedCodeCursorTarget; score: number } | null = null;

  for (const candidate of candidates) {
    let cursor: GuidedCodeCursorTarget | null = null;

    if (/[^A-Za-z0-9_$]/u.test(candidate.text)) {
      cursor = findTokenCursor({
        codeLines: options.codeLines,
        orderedLines,
        textLines: options.textLines,
        token: candidate.text,
      });
    }

    if (cursor === null) {
      const word =
        findWordMatch(candidate.text, codeWords, linePriority) ??
        findWordMatch(candidate.text, textWords, linePriority);

      if (word !== null) {
        cursor = {
          column: word.column,
          length: word.length,
          line: word.line,
        };
      }
    }

    if (cursor === null) {
      continue;
    }

    const score =
      (candidate.backticked ? 100 : 0) +
      (focusedLineSet.has(cursor.line) ? 25 : 0) +
      (looksLikeCode(candidate.text) ? 8 : 0) +
      Math.min(candidate.text.length, 20) -
      candidate.order * 0.2;

    if (best === null || score > best.score) {
      best = { cursor, score };
    }
  }

  return best?.cursor ?? null;
}

function snappedLength(
  snapped: CodeWordRange,
  authoredColumn: number | null,
  authoredLength: number | null
) {
  if (authoredLength === null) {
    return snapped.length;
  }

  if (authoredColumn !== snapped.column) {
    return snapped.length;
  }

  return Math.max(authoredLength, snapped.length);
}

interface AuthoredCursorInputs {
  readonly codeLines: readonly string[];
  readonly fallbackLine: number;
  readonly focusedLines: readonly number[];
  readonly focusCursor: GuidedExplanationFocus["cursor"];
  readonly sourceLines: readonly string[];
  readonly textLines: readonly string[];
}

// oxlint-disable-next-line complexity
function authoredCursor(inputs: AuthoredCursorInputs) {
  const { codeLines, focusCursor, fallbackLine, focusedLines, textLines } =
    inputs;

  const sourceLineCount = inputs.sourceLines.length;

  const preferredLine = Math.min(
    Math.max(Math.round(focusCursor?.line ?? fallbackLine), 1),
    sourceLineCount
  );

  const orderedLines = priorityLineNumbers({
    focusLines: focusedLines,
    lineCount: sourceLineCount,
    preferredLine,
  });

  if (focusCursor?.token !== undefined) {
    const tokenCursor = findTokenCursor({
      codeLines,
      orderedLines,
      textLines,
      token: focusCursor.token,
    });

    if (tokenCursor !== null) {
      return tokenCursor;
    }

    if (focusCursor.column === undefined) {
      return null;
    }
  }

  const lineText = codeLines[preferredLine - 1] ?? "";

  if (lineText.trim() !== "") {
    const snapped =
      focusCursor?.column === undefined
        ? firstIdentifierOnLine(lineText)
        : wordAtColumn(lineText, Math.round(focusCursor.column));

    if (snapped !== null) {
      const availableLength = Math.max(
        lineText.length - (snapped.column - 1),
        1
      );

      const authoredColumn =
        focusCursor?.column === undefined
          ? null
          : Math.round(focusCursor.column);

      const authoredLength =
        focusCursor?.length === undefined
          ? null
          : Math.min(
              Math.max(Math.round(focusCursor.length), 1),
              availableLength
            );

      const length = snappedLength(snapped, authoredColumn, authoredLength);

      return { column: snapped.column, length, line: preferredLine };
    }
  }

  if (focusCursor?.column !== undefined) {
    return null;
  }

  for (const line of focusedLines) {
    if (line === preferredLine) {
      continue;
    }

    const firstWord = firstIdentifierOnLine(codeLines[line - 1] ?? "");

    if (firstWord !== null) {
      return { column: firstWord.column, length: firstWord.length, line };
    }
  }

  return null;
}

function chooseCursor(options: {
  readonly authored: GuidedCodeCursorTarget | null;
  readonly authoredLines: readonly number[];
  readonly codeLines: readonly string[];
  readonly focusCursor: GuidedExplanationFocus["cursor"];
  readonly narration: string;
  readonly narrationCursor: GuidedCodeCursorTarget | null;
}) {
  const {
    authored,
    authoredLines,
    codeLines,
    focusCursor,
    narration,
    narrationCursor,
  } = options;

  const authoredHasPosition =
    focusCursor?.token !== undefined || focusCursor?.column !== undefined;

  if (!authoredHasPosition) {
    return narrationCursor ?? authored;
  }

  if (authored === null) {
    return narrationCursor;
  }

  if (focusCursor?.token !== undefined || narrationCursor === null) {
    return authored;
  }

  const authoredWord = codeWordAtTarget(codeLines, authored);

  if (authoredWord === null) {
    return authored;
  }

  const narrationIsFocused =
    authoredLines.length === 0 || authoredLines.includes(narrationCursor.line);

  if (!narrationIsFocused || narrationMentionsWord(narration, authoredWord)) {
    return authored;
  }

  return narrationCursor;
}

/**
 * Purposes one guided explanation code stage's spotlight from the authored
 * focus (when present) plus the narration text.
 *
 * Rules, from the spec doc:
 * - blank code gets no spotlight,
 * - authored `focus.lines` wins, invalid line numbers are ignored,
 * - authored `focus.cursor.token` is located in the excerpt and overrides
 *   column counting; `line`/`column`/`length` are normalized and snapped to
 *   real tokens,
 * - lessons without a usable cursor infer the narrated line by matching
 *   backticked references and narration identifiers against the code,
 *   preferring authored focus lines,
 * - the resolved cursor's line is always kept bright so the pointer never
 *   points at a dimmed line.
 */
export function resolveGuidedCodeFocus(options: {
  readonly focus?: GuidedExplanationFocus | undefined;
  readonly narration: string;
  readonly source: string;
}) {
  if (options.source.trim() === "") {
    return null;
  }

  const sourceLines = codeLinesOf(options.source);
  const { codeLines, textLines } = maskSourceLines(sourceLines);
  const { focus } = options;
  const sourceLineCount = sourceLines.length;

  const authoredLines =
    focus === undefined
      ? []
      : [...new Set(focus.lines)]
          .filter((line) => line >= 1 && line <= sourceLineCount)
          .toSorted((left, right) => left - right);

  const narrationCursor = cursorFromNarration({
    codeLines,
    focusedLines: authoredLines,
    narration: options.narration,
    sourceLines,
    textLines,
  });

  if (
    focus !== undefined &&
    (focus.cursor !== undefined || authoredLines.length > 0)
  ) {
    const authored = authoredCursor({
      codeLines,
      fallbackLine: authoredLines[0] ?? focus.cursor?.line ?? 1,
      focusedLines: authoredLines,
      focusCursor: focus.cursor,
      sourceLines,
      textLines,
    });

    const cursor = chooseCursor({
      authored,
      authoredLines,
      codeLines,
      focusCursor: focus.cursor,
      narration: options.narration,
      narrationCursor,
    });

    if (authoredLines.length > 0) {
      const lines = new Set(authoredLines);

      if (cursor !== null) {
        lines.add(cursor.line);
      }

      return {
        cursor,
        lines: [...lines].toSorted((left, right) => left - right),
      };
    }

    if (cursor !== null) {
      return { cursor, lines: [cursor.line] };
    }
  }

  if (narrationCursor !== null) {
    return { cursor: narrationCursor, lines: [narrationCursor.line] };
  }

  return null;
}
