/**
 * Line identity across guided-explanation steps.
 *
 * Effect Institute never unmounts a code line: lines missing from the next
 * frame stay mounted, frozen at their last position, and animate to invisible
 * while the surviving lines spring to their new slots. Curio's steps carry a
 * whole source string per step rather than a slot tree, so identity has to be
 * recovered by matching lines between the two sources. This module owns that
 * match and the pooled frame it produces.
 *
 * The result is pure: the stage keeps the previous frame in state and asks for
 * the next one whenever the source changes.
 */

export interface StagedCodeLine {
  /** Stable for the lifetime of the stage once assigned. */
  readonly id: number;
  readonly text: string;
  /** False while the line is pooled: mounted, invisible, frozen at `y`. */
  readonly visible: boolean;
  /** Target offset from the top of the block, in pixels. */
  readonly y: number;
}

export interface StagedCodeFrame {
  readonly lines: readonly StagedCodeLine[];
  /** Id to hand out next; only ever grows. */
  readonly nextId: number;
  /** Lines in the current source (not counting pooled ones). */
  readonly visibleCount: number;
}

export const EMPTY_CODE_FRAME: StagedCodeFrame = {
  lines: [],
  nextId: 0,
  visibleCount: 0,
};

export function codeSourceLines(source: string): string[] {
  // An empty excerpt has no lines; a blank line inside one still counts.
  return source === "" ? [] : source.split("\n");
}

/** DP cell for the LCS pass; a missing row/column reads as zero. */
function cell(row: readonly number[] | undefined, column: number): number {
  return row?.[column] ?? 0;
}

/** Longest-common-subsequence pairing, returned as nextIndex → previousIndex. */
function lcsPairs(
  previous: readonly string[],
  next: readonly string[]
): Map<number, number> {
  const rows = previous.length;
  const columns = next.length;
  const lengths: number[][] = Array.from({ length: rows + 1 }, () =>
    Array.from({ length: columns + 1 }, () => 0)
  );
  for (let row = rows - 1; row >= 0; row -= 1) {
    const current = lengths[row];
    const below = lengths[row + 1];
    if (current === undefined) {
      continue;
    }
    for (let column = columns - 1; column >= 0; column -= 1) {
      current[column] =
        previous[row] === next[column]
          ? cell(below, column + 1) + 1
          : Math.max(cell(below, column), cell(current, column + 1));
    }
  }

  const pairs = new Map<number, number>();
  let row = 0;
  let column = 0;
  while (row < rows && column < columns) {
    if (previous[row] === next[column]) {
      pairs.set(column, row);
      row += 1;
      column += 1;
    } else if (
      cell(lengths[row + 1], column) >= cell(lengths[row], column + 1)
    ) {
      row += 1;
    } else {
      column += 1;
    }
  }
  return pairs;
}

/** Indexes of every text that appears in `texts`, in first-seen order. */
function indexesByText(texts: readonly string[]): Map<string, number[]> {
  const byText = new Map<string, number[]>();
  for (const [index, text] of texts.entries()) {
    const found = byText.get(text);
    if (found === undefined) {
      byText.set(text, [index]);
    } else {
      found.push(index);
    }
  }
  return byText;
}

/**
 * Pairs each next line with the previous line it continues.
 *
 * First pass: a line whose text is unique on both sides keeps its identity even
 * when it moved, which is what makes reorders slide instead of re-enter.
 * Second pass: LCS on everything else, so duplicates and near-matches still
 * line up in order.
 */
function matchLines(
  previous: readonly string[],
  next: readonly string[]
): Map<number, number> {
  const matches = new Map<number, number>();
  const usedPrevious = new Set<number>();
  const usedNext = new Set<number>();

  const previousByText = indexesByText(previous);
  const nextByText = indexesByText(next);
  for (const [text, previousIndexes] of previousByText) {
    const nextIndexes = nextByText.get(text);
    const [previousIndex] = previousIndexes;
    const [nextIndex] = nextIndexes ?? [];
    if (
      previousIndexes.length !== 1 ||
      nextIndexes?.length !== 1 ||
      previousIndex === undefined ||
      nextIndex === undefined
    ) {
      continue;
    }
    matches.set(nextIndex, previousIndex);
    usedPrevious.add(previousIndex);
    usedNext.add(nextIndex);
  }

  const previousRest: number[] = [];
  for (const index of previous.keys()) {
    if (!usedPrevious.has(index)) {
      previousRest.push(index);
    }
  }
  const nextRest: number[] = [];
  for (const index of next.keys()) {
    if (!usedNext.has(index)) {
      nextRest.push(index);
    }
  }
  const pairs = lcsPairs(
    previousRest.map((index) => previous[index] ?? ""),
    nextRest.map((index) => next[index] ?? "")
  );
  for (const [localNext, localPrevious] of pairs) {
    const nextIndex = nextRest[localNext];
    const previousIndex = previousRest[localPrevious];
    if (nextIndex !== undefined && previousIndex !== undefined) {
      matches.set(nextIndex, previousIndex);
    }
  }
  return matches;
}

function byPosition(left: StagedCodeLine, right: StagedCodeLine): number {
  return left.y - right.y || left.id - right.id;
}

/**
 * Advances the frame to a new source. Unchanged lines keep their id and slide
 * to their new slot; new lines get fresh ids (so they mount and animate in);
 * removed lines are pooled at their last position instead of unmounting.
 *
 * On-screen lines are matched first so a visible line always beats a pooled
 * one for the same text; pooled lines are only reused once the current frame's
 * lines have been placed.
 */
export function nextCodeFrame(
  frame: StagedCodeFrame,
  source: string,
  lineHeight: number
): StagedCodeFrame {
  if (source === "" && frame.lines.length === 0) {
    return EMPTY_CODE_FRAME;
  }
  const nextTexts = codeSourceLines(source);
  const visibleLines = frame.lines
    .filter((line) => line.visible)
    .toSorted(byPosition);
  const pooledLines = frame.lines
    .filter((line) => !line.visible)
    .toSorted(byPosition);

  const matchedByNextIndex = new Map<number, StagedCodeLine>();
  const matchedIds = new Set<number>();
  const visibleMatches = matchLines(
    visibleLines.map((line) => line.text),
    nextTexts
  );
  for (const [nextIndex, previousIndex] of visibleMatches) {
    const line = visibleLines[previousIndex];
    if (line !== undefined) {
      matchedByNextIndex.set(nextIndex, line);
      matchedIds.add(line.id);
    }
  }

  const lingeringNextIndexes: number[] = [];
  for (const index of nextTexts.keys()) {
    if (!matchedByNextIndex.has(index)) {
      lingeringNextIndexes.push(index);
    }
  }
  if (lingeringNextIndexes.length > 0 && pooledLines.length > 0) {
    const pooledMatches = matchLines(
      pooledLines.map((line) => line.text),
      lingeringNextIndexes.map((index) => nextTexts[index] ?? "")
    );
    for (const [localNext, pooledIndex] of pooledMatches) {
      const nextIndex = lingeringNextIndexes[localNext];
      const line = pooledLines[pooledIndex];
      if (nextIndex !== undefined && line !== undefined) {
        matchedByNextIndex.set(nextIndex, line);
        matchedIds.add(line.id);
      }
    }
  }

  const byId = new Map<number, StagedCodeLine>(
    frame.lines.map((line) => [line.id, line])
  );
  let { nextId } = frame;

  for (const [index, text] of nextTexts.entries()) {
    const y = index * lineHeight;
    const match = matchedByNextIndex.get(index);
    if (match === undefined) {
      byId.set(nextId, { id: nextId, text, visible: true, y });
      nextId += 1;
      continue;
    }
    byId.set(match.id, { ...match, text, visible: true, y });
  }

  // Survivors not in the new source fade out where they last stood. Lines that
  // were already pooled keep their entry untouched.
  for (const line of visibleLines) {
    if (!matchedIds.has(line.id)) {
      byId.set(line.id, { ...line, visible: false });
    }
  }

  return {
    lines: [...byId.values()].toSorted(byPosition),
    nextId,
    visibleCount: nextTexts.length,
  };
}

/** The ids of the current source's lines, in reading order. */
export function visibleCodeLineIds(frame: StagedCodeFrame): readonly number[] {
  return frame.lines
    .filter((line) => line.visible)
    .toSorted(byPosition)
    .map((line) => line.id);
}
