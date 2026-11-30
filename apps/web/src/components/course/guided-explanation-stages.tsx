import type { GuidedExplanationFocus } from "@curio/api/domain/course";
import { highlightCode } from "@curio/ui/components/ai-elements/code-block";
import type {
  BundledLanguage,
  ThemedToken,
  TokenizedCode,
} from "@curio/ui/components/ai-elements/code-block";
import { MessageResponse } from "@curio/ui/components/ai-elements/message";
import { MousePointer2 } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Variants } from "motion/react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, ReactElement, ReactNode, RefObject } from "react";

import {
  EMPTY_CODE_FRAME,
  nextCodeFrame,
  visibleCodeLineIds,
} from "./guided-code-frame";
import type { StagedCodeFrame, StagedCodeLine } from "./guided-code-frame";
import { resolveGuidedCodeFocus } from "./guided-explanation-focus";
import type {
  GuidedCodeCursorTarget,
  GuidedCodeFocus,
} from "./guided-explanation-focus";

/** Effect Institute dims the lines that are not being narrated to 40%. */
const DIM_OPACITY = 0.4;
const CURSOR_SIZE = 24;
const CURSOR_BELOW_LINE = 4;
/** MousePointer2's tip sits 4px inside its 24px view box. Offset the box so
 * the tip lands under the focused token instead of the icon's top-left corner. */
const CURSOR_TIP_INSET = 4;

/* ------------------------- step-to-step code motion ------------------------ */

/** Line position: a spring, so a line that moves slots travels instead of
 * jumping. Mirrors the institute's LINE_TRANSITION. */
const LINE_TRANSITION = {
  type: "spring" as const,
  bounce: 0,
  visualDuration: 0.45,
};
/** Fades are shorter than the travel spring: a line is readable before it
 * settles, which keeps fast narration from feeling laggy. */
const LINE_OPACITY_TRANSITION = { duration: 0.3, ease: "easeInOut" as const };
/** The block grows and shrinks with its line count. */
const CONTAINER_TRANSITION = {
  type: "spring" as const,
  bounce: 0,
  visualDuration: 0.35,
};
const LINE_BLUR = "blur(4px)";
const REDUCED_TRANSITION = { duration: 0.01 };
/** Springs keep moving after their visual duration; overlays (cursor) are
 * re-measured while they settle so the pointer does not stop mid-flight. */
const TRANSITION_TRACK_MS = 1700;
/** `text-lg leading-8` renders a 32px line; used until the real value is read. */
const FALLBACK_LINE_HEIGHT = 32;

interface GuidedStageSpan {
  readonly content: string;
  /** Exclusive character offsets within the line. */
  readonly end: number;
  readonly start: number;
  readonly style?: CSSProperties;
}

interface GuidedStageLine {
  readonly spans: readonly GuidedStageSpan[];
}

/** A highlighted stage's palette; tokens are attached per line id. */
interface GuidedTokens {
  readonly bg: string;
  readonly fg: string;
}

interface GuidedCursorLayout {
  readonly x: number;
  readonly y: number;
}

/** Effect-Institute-style stage transitions for prose and for the wrapper that
 * swaps a code stage for a prose stage: the incoming visual slides up from the
 * narration direction with a blur-fade, the outgoing one lifts away. Mirrored
 * when stepping backwards. */
export const stageVariants: Variants = {
  enter: (direction: number) => ({
    opacity: 0,
    y: 26 * direction,
    filter: "blur(6px)",
  }),
  center: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { duration: 0.34, ease: [0.22, 1, 0.36, 1] },
  },
  exit: (direction: number) => ({
    opacity: 0,
    y: -20 * direction,
    filter: "blur(4px)",
    transition: { duration: 0.22, ease: [0.4, 0, 1, 1] },
  }),
};

/** Reduced motion: crossfade only, no travel. */
export const reducedStageVariants: Variants = {
  enter: { opacity: 0 },
  center: { opacity: 1, transition: { duration: 0.15 } },
  exit: { opacity: 0, transition: { duration: 0.1 } },
};

/** The Director may omit a step's language; guess from the source instead of
 * falling straight to "text", which removes all syntax color. The result is
 * a best-effort hint: highlightCode degrades unknown names to plain. */
export function guidedCodeLanguageHint(
  language: string | undefined,
  source: string
): string {
  const aliases: Record<string, string> = {
    cjs: "javascript",
    go: "go",
    js: "javascript",
    jsx: "jsx",
    mjs: "javascript",
    shell: "bash",
    sh: "bash",
    ts: "typescript",
    tsx: "tsx",
    yml: "yaml",
    zsh: "bash",
  };
  const languageHint = language?.trim().toLowerCase();
  // A generic "text"/"code" hint disables syntax color even when the excerpt
  // is unmistakably JavaScript or Python, so treat those as "guess for me".
  const genericHints = new Set([
    "",
    "code",
    "none",
    "plain",
    "plaintext",
    "text",
  ]);
  if (languageHint !== undefined && !genericHints.has(languageHint)) {
    return aliases[languageHint] ?? languageHint;
  }
  if (/\bdef\s+\w+\s*\(|:\s*$/mu.test(source) && !/[;{]\s*$/mu.test(source)) {
    return "python";
  }
  if (
    /^\s*(?:CREATE TABLE|INSERT INTO|SELECT\s|UPDATE\s|ALTER TABLE)/imu.test(
      source
    )
  ) {
    return "sql";
  }
  if (
    source.startsWith("#!") ||
    /^\s*(?:cd |sudo |npm |pnpm |yarn |git |curl |echo )/mu.test(source)
  ) {
    return "bash";
  }
  if (
    /^\s*(?:const |let |import |export |function |async function)/mu.test(
      source
    ) ||
    source.includes("=>")
  ) {
    return "typescript";
  }
  if (/\bfunc\s+\w+\s*\(/u.test(source)) {
    return "go";
  }
  if (/\bfn\s+\w+\s*\(|\blet\s+mut\s/u.test(source)) {
    return "rust";
  }
  if (/\{\s*"[^"]*"\s*:/u.test(source)) {
    return "json";
  }
  return "text";
}

/** Maps a shiki token's bitflag font styles onto CSS properties. */
function tokenStyle(token: ThemedToken): CSSProperties {
  // Shiki stores font styles as a bitfield: 1=italic, 2=bold, 4=underline.
  // oxlint-disable-next-line no-bitwise -- the flags genuinely are bits
  let fontStyle: "italic" | undefined;
  let fontWeight: "bold" | undefined;
  let textDecoration: "underline" | undefined;
  // oxlint-disable-next-line no-bitwise -- bitfield test
  if ((token.fontStyle ?? 0) & 1) {
    fontStyle = "italic";
  }
  // oxlint-disable-next-line no-bitwise -- bitfield test
  if ((token.fontStyle ?? 0) & 2) {
    fontWeight = "bold";
  }
  // oxlint-disable-next-line no-bitwise -- bitfield test
  if ((token.fontStyle ?? 0) & 4) {
    textDecoration = "underline";
  }
  return {
    backgroundColor: token.bgColor,
    color: token.color,
    fontStyle,
    fontWeight,
    textDecoration,
    ...token.htmlStyle,
  } as CSSProperties;
}

/** Builds one line's spans with character offsets, so the cursor range can be
 * projected onto individual tokens (and glow only the narrated token). */
function guidedLine(tokens: readonly ThemedToken[]): GuidedStageLine {
  let offset = 0;
  const spans = tokens.map((token) => {
    const start = offset;
    offset += token.content.length;
    return {
      content: token.content,
      end: offset,
      start,
      style: tokenStyle(token),
    };
  });
  return { spans };
}

/** Finds the bounding rect of a character range inside one rendered line. A
 * DOM Range handles token spans, ligatures, and the active font exactly. */
function measureTextRange(
  lineElement: HTMLElement,
  start: number,
  end: number
): DOMRect | null {
  const walker = document.createTreeWalker(lineElement, NodeFilter.SHOW_TEXT);
  let position = 0;
  let startNode: Node | null = null;
  let startOffset = 0;
  let endNode: Node | null = null;
  let endOffset = 0;
  let node = walker.nextNode();
  while (node !== null) {
    const length = node.textContent?.length ?? 0;
    const nodeEnd = position + length;
    if (startNode === null && start < nodeEnd) {
      startNode = node;
      startOffset = Math.max(0, start - position);
    }
    if (endNode === null && end <= nodeEnd) {
      endNode = node;
      endOffset = Math.max(0, end - position);
      break;
    }
    position = nodeEnd;
    node = walker.nextNode();
  }
  if (startNode === null || endNode === null) {
    return null;
  }
  const range = document.createRange();
  range.setStart(
    startNode,
    Math.min(startOffset, startNode.textContent?.length ?? 0)
  );
  range.setEnd(endNode, Math.min(endOffset, endNode.textContent?.length ?? 0));
  const rect = range.getBoundingClientRect();
  return rect.width === 0 && rect.height === 0 ? null : rect;
}

/** Measures the cursor's target against the real rendered code so the pointer
 * springs to the narrated token rather than a guessed character width.
 *
 * Lines are absolutely positioned and animated with transforms, so their layout
 * offset never changes; every measurement is relative to the rendered rects,
 * which do include the spring. During a step transition the pointer is
 * re-measured every frame for the spring's settling window. */
function useGuidedCursorLayout(options: {
  readonly containerRef: RefObject<HTMLPreElement | null>;
  readonly cursor: GuidedCodeCursorTarget | null;
  readonly frame: StagedCodeFrame;
}): GuidedCursorLayout | null {
  const { containerRef, cursor, frame } = options;
  const [layout, setLayout] = useState<GuidedCursorLayout | null>(null);
  const layoutRef = useRef<GuidedCursorLayout | null>(null);

  const publish = useCallback((next: GuidedCursorLayout | null): void => {
    const previous = layoutRef.current;
    const unchanged =
      previous === null || next === null
        ? previous === next
        : Math.abs(previous.x - next.x) < 0.5 &&
          Math.abs(previous.y - next.y) < 0.5;
    if (unchanged) {
      return;
    }
    layoutRef.current = next;
    setLayout(next);
  }, []);

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (container === null || cursor === null) {
      publish(null);
      return;
    }
    const lineElement = container.querySelector<HTMLElement>(
      `[data-guided-line="${cursor.line}"]`
    );
    if (lineElement === null) {
      publish(null);
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const lineRect = lineElement.getBoundingClientRect();
    const start = Math.max(0, cursor.column - 1);
    // Always measure at least one character so a zero-length caret still has
    // a stable centre to spring to.
    const end = Math.max(start + 1, start + cursor.length);
    const textRect = measureTextRange(lineElement, start, end) ?? lineRect;
    const left = textRect.left - containerRect.left;
    const height = Math.max(2, textRect.height);
    // Rects include the line's spring offset, so the pointer follows the code
    // while it travels to its new slot.
    publish({
      // Place MousePointer2's tip at the token's centre, just below its text.
      x: left + Math.max(2, textRect.width) / 2 - CURSOR_TIP_INSET,
      y:
        textRect.top -
        containerRect.top +
        height +
        CURSOR_BELOW_LINE -
        CURSOR_TIP_INSET,
    });
  }, [containerRef, cursor, publish]);

  // Re-measure after highlighting lands, through the whole spring settle, and
  // whenever the panel or viewport resizes.
  useLayoutEffect(() => {
    measure();
    const startedAt = performance.now();
    const tick = (): void => {
      measure();
      if (performance.now() - startedAt < TRANSITION_TRACK_MS) {
        frameId = requestAnimationFrame(tick);
      }
    };
    let frameId = requestAnimationFrame(tick);
    const container = containerRef.current;
    let observer: ResizeObserver | null = null;
    if (container !== null && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(container);
    }
    window.addEventListener("resize", measure);
    let cancelled = false;
    void (async () => {
      await document.fonts?.ready;
      if (!cancelled) {
        measure();
      }
    })();
    return () => {
      cancelled = true;
      cancelAnimationFrame(frameId);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
    // frame is a re-measure trigger: its line positions change the character
    // rects even when the cursor stays on the same token.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- listed above intentionally
  }, [containerRef, frame, measure]);

  return layout;
}

/** Line opacity: pooled lines vanish, dimmed lines recede, focused lines stay
 * fully readable. */
function lineOpacity(visible: boolean, dimmed: boolean): number {
  if (!visible) {
    return 0;
  }
  return dimmed ? DIM_OPACITY : 1;
}

/** Renders one line from its highlighted spans, falling back to plain text
 * until the async highlight for the current source lands. */
function renderLineContent(
  line: StagedCodeLine,
  tokens: GuidedStageLine | undefined
): ReactNode {
  if (tokens === undefined) {
    return line.text === "" ? "\u00A0" : line.text;
  }
  if (tokens.spans.length === 0) {
    return "\u00A0";
  }
  return tokens.spans.map((span, spanIndex) => (
    <span
      className="dark:!bg-[var(--shiki-dark-bg)] dark:!text-[var(--shiki-dark)]"
      key={spanIndex}
      style={span.style}
    >
      {span.content}
    </span>
  ));
}

interface CodeStageLineProps {
  readonly animateEntry: boolean;
  readonly dimmed: boolean;
  readonly line: StagedCodeLine;
  readonly lineHeight: number;
  readonly lineNumber: number;
  readonly reducedMotion: boolean;
  readonly tokens: GuidedStageLine | undefined;
}

/** One permanently-mounted line: position, opacity and blur are pure functions
 * of the current frame, so any sequence of steps converges to the right state.
 * Only a genuinely new line mounts, and only then does it animate in. */
const CodeStageLine = memo(
  ({
    animateEntry,
    dimmed,
    line,
    lineHeight,
    lineNumber,
    reducedMotion,
    tokens,
  }: CodeStageLineProps): ReactElement => {
    const moveTransition = reducedMotion ? REDUCED_TRANSITION : LINE_TRANSITION;
    const fadeTransition = reducedMotion
      ? REDUCED_TRANSITION
      : LINE_OPACITY_TRANSITION;
    const opacity = lineOpacity(line.visible, dimmed);
    const blurred = line.visible ? "blur(0px)" : LINE_BLUR;
    return (
      <motion.div
        animate={{ opacity, y: line.y }}
        aria-hidden={line.visible ? undefined : true}
        className="absolute top-0 left-0 w-full"
        data-guided-line={line.visible ? lineNumber : undefined}
        initial={animateEntry ? { opacity: 0, y: line.y } : false}
        style={{ height: lineHeight }}
        transition={{ opacity: fadeTransition, y: moveTransition }}
      >
        <motion.span
          animate={{ filter: blurred }}
          className="block whitespace-pre"
          initial={animateEntry ? { filter: LINE_BLUR } : false}
          transition={{ filter: moveTransition }}
        >
          {renderLineContent(line, tokens)}
        </motion.span>
      </motion.div>
    );
  }
);

CodeStageLine.displayName = "CodeStageLine";

/** Code stage with shiki highlighting, contrast-based line focus, and a floating
 * cursor that springs to the token being explained.
 *
 * Steps that continue one walkthrough keep this component mounted; changing
 * `source` updates the line frame and the lines morph (survivors spring to new
 * slots, new lines blur in, removed lines fade out where they stood) instead of
 * the whole excerpt remounting. */
export function GuidedCodeStage(props: {
  focus?: GuidedExplanationFocus | undefined;
  language: string;
  narration: string;
  source: string;
}): ReactElement {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const codeRef = useRef<HTMLPreElement>(null);
  const [lineHeight, setLineHeight] = useState(FALLBACK_LINE_HEIGHT);
  const [frame, setFrame] = useState<StagedCodeFrame>(() =>
    nextCodeFrame(EMPTY_CODE_FRAME, props.source, FALLBACK_LINE_HEIGHT)
  );
  const frameRef = useRef(frame);
  const [tokensById, setTokensById] = useState<
    ReadonlyMap<number, GuidedStageLine>
  >(() => new Map());
  const [palette, setPalette] = useState<GuidedTokens | null>(null);
  // The first paint (per stage mount) renders without entry animations; later
  // source changes mount new lines, which animate in.
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- flipping the entry-animation flag after the first commit is the point
    setPainted(true);
  }, []);

  // The pre's computed line height drives every line slot; reading it beats
  // hardcoding `leading-8` and survives a design-token change.
  useLayoutEffect(() => {
    const container = codeRef.current;
    if (container === null) {
      return;
    }
    const measure = (): void => {
      const parsed = Number(getComputedStyle(container).lineHeight);
      if (Number.isFinite(parsed) && parsed > 0) {
        setLineHeight(parsed);
      }
    };
    measure();
    let cancelled = false;
    void (async () => {
      await document.fonts?.ready;
      if (!cancelled) {
        measure();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // A new source (or a line-height change) advances the line frame. Running in
  // a layout effect means the committed frame is the one painted.
  useLayoutEffect(() => {
    const next = nextCodeFrame(frameRef.current, props.source, lineHeight);
    frameRef.current = next;
    setFrame(next);
  }, [lineHeight, props.source]);

  useEffect(() => {
    let cancelled = false;
    const applyTokens = (result: TokenizedCode): void => {
      if (cancelled) {
        return;
      }
      setPalette({ bg: result.bg, fg: result.fg });
      const ids = visibleCodeLineIds(frameRef.current);
      setTokensById((previous) => {
        const next = new Map(previous);
        for (const [index, lineTokens] of result.tokens.entries()) {
          const id = ids[index];
          if (id !== undefined) {
            next.set(id, guidedLine(lineTokens));
          }
        }
        return next;
      });
    };
    // highlightCode is a sync-cache + async-callback API: a cache hit
    // returns the tokens WITHOUT invoking the callback, so the sync result
    // must be consumed here too (otherwise revisited steps lose all
    // highlighting).
    const cachedTokens = highlightCode(
      props.source,
      // highlightCode accepts only shiki's bundled languages, and the plain
      // fallback "text" is not one of them. The hint above is already a
      // best-effort guess, so this stays a documented boundary cast.
      props.language as BundledLanguage
    );
    if (cachedTokens !== null) {
      applyTokens(cachedTokens);
    }
    highlightCode(props.source, props.language as BundledLanguage, applyTokens);
    return () => {
      cancelled = true;
    };
  }, [props.language, props.source]);

  const resolvedFocus: GuidedCodeFocus | null = useMemo(
    () =>
      resolveGuidedCodeFocus({
        focus: props.focus,
        narration: props.narration,
        source: props.source,
      }),
    [props.focus, props.narration, props.source]
  );
  const cursor = resolvedFocus?.cursor ?? null;
  const cursorLayout = useGuidedCursorLayout({
    containerRef: codeRef,
    cursor,
    frame,
  });
  const focusedLines = new Set<number>(resolvedFocus?.lines);

  const visibleLines = frame.lines.filter((line) => line.visible);
  // A hidden sizer keeps the pre as wide as the longest line now that every
  // line is absolutely positioned and cannot contribute width.
  let widestLine = "";
  for (const line of visibleLines) {
    if (line.text.length > widestLine.length) {
      widestLine = line.text;
    }
  }

  const cursorTransition = prefersReducedMotion
    ? { duration: 0.01 }
    : { type: "spring" as const, visualDuration: 0.5, bounce: 0.35 };
  return (
    <div className="flex flex-1 items-center justify-center overflow-x-auto">
      <pre
        className="relative w-max rounded-sm p-4 pb-10 font-mono text-lg leading-8 dark:!bg-[var(--shiki-dark-bg)] dark:!text-[var(--shiki-dark)]"
        ref={codeRef}
        style={
          palette === null
            ? undefined
            : { backgroundColor: palette.bg, color: palette.fg }
        }
      >
        <div
          aria-hidden="true"
          className="invisible h-0 overflow-hidden whitespace-pre"
        >
          {widestLine === "" ? "\u00A0" : widestLine}
        </div>
        <motion.div
          animate={{ height: frame.visibleCount * lineHeight }}
          className="relative"
          initial={false}
          transition={
            prefersReducedMotion ? REDUCED_TRANSITION : CONTAINER_TRANSITION
          }
        >
          {frame.lines.map((line) => {
            const lineNumber = Math.round(line.y / lineHeight) + 1;
            return (
              <CodeStageLine
                animateEntry={painted}
                dimmed={
                  line.visible &&
                  focusedLines.size > 0 &&
                  !focusedLines.has(lineNumber)
                }
                key={line.id}
                line={line}
                lineHeight={lineHeight}
                lineNumber={lineNumber}
                reducedMotion={prefersReducedMotion}
                tokens={tokensById.get(line.id)}
              />
            );
          })}
        </motion.div>
        <AnimatePresence>
          {cursorLayout === null ? null : (
            <motion.span
              animate={{
                filter: "blur(0px)",
                opacity: 1,
                scale: 1,
                x: cursorLayout.x,
                y: cursorLayout.y,
              }}
              aria-hidden="true"
              className="text-foreground pointer-events-none absolute top-0 left-0 z-20"
              exit={{
                filter: "blur(4px)",
                opacity: 0,
                scale: 0.7,
              }}
              initial={{
                filter: "blur(4px)",
                opacity: 0,
                scale: 0.7,
                x: cursorLayout.x + 40,
                y: cursorLayout.y + 30,
              }}
              key="guided-code-cursor"
              style={{ height: CURSOR_SIZE, width: CURSOR_SIZE }}
              transition={cursorTransition}
            >
              <MousePointer2
                aria-hidden="true"
                className="size-6 drop-shadow-[0_2px_5px_rgba(0,0,0,0.55)]"
                fill="currentColor"
                strokeWidth={1.5}
              />
            </motion.span>
          )}
        </AnimatePresence>
      </pre>
    </div>
  );
}

/** Markdown stage: prose blocks drift in one by one, in narration order. */
export function GuidedMarkdownStage(props: { source: string }): ReactElement {
  const blocks = props.source
    .split(/\n{2,}/u)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);

  return (
    <div className="space-y-5 text-[16px] leading-8">
      {blocks.map((block, blockIndex) => (
        <div
          className="animate-guided-block-in"
          key={blockIndex}
          style={
            {
              "--guided-delay": `${120 + Math.min(blockIndex * 90, 800)}ms`,
            } as CSSProperties
          }
        >
          <MessageResponse>{block}</MessageResponse>
        </div>
      ))}
    </div>
  );
}
