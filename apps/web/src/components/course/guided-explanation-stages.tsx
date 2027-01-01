import type { GuidedExplanationFocus } from "@curio/api/domain/course";
import { highlightCode } from "@curio/ui/lib/ai-elements/code-highlighter";
import type {
  ThemedToken,
  TokenizedCode,
} from "@curio/ui/lib/ai-elements/code-highlighter";
import { MousePointer2 } from "lucide-react";
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  m,
  useReducedMotion,
} from "motion/react";
import type { MotionStyle } from "motion/react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, RefObject } from "react";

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

const DIM_OPACITY = 0.4;
const CURSOR_BELOW_LINE = 4;

const CURSOR_TIP_INSET = 4;

const LINE_TRANSITION = {
  type: "spring" as const,
  bounce: 0,
  visualDuration: 0.45,
};

const LINE_OPACITY_TRANSITION = { duration: 0.3, ease: "easeInOut" as const };

const CONTAINER_TRANSITION = {
  type: "spring" as const,
  bounce: 0,
  visualDuration: 0.35,
};

const LINE_BLUR = "blur(4px)";
const REDUCED_TRANSITION = { duration: 0.01 };

const TRANSITION_TRACK_MS = 1700;

const FALLBACK_LINE_HEIGHT = 32;

interface GuidedStageSpan {
  readonly content: string;
  readonly end: number;
  readonly start: number;
  readonly style?: CSSProperties;
}

interface GuidedStageLine {
  readonly spans: readonly GuidedStageSpan[];
}

interface GuidedTokens {
  readonly bg: string;
  readonly fg: string;
}

interface GuidedCursorLayout {
  readonly x: number;
  readonly y: number;
}

interface GuidedLineStyle extends MotionStyle {
  readonly "--guided-line-height": string;
}

interface GuidedContainerStyle extends MotionStyle {
  readonly "--guided-container-height": string;
}

interface ShikiPaletteStyle extends CSSProperties {
  readonly "--shiki-dark": string;
  readonly "--shiki-dark-bg": string;
  readonly "--shiki-palette-bg": string;
  readonly "--shiki-palette-fg": string;
}

function tokenStyle(token: ThemedToken) {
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
  };
}

function guidedLine(tokens: readonly ThemedToken[]) {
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

function measureTextRange(
  lineElement: HTMLElement,
  start: number,
  end: number
) {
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

function useGuidedCursorLayout(options: {
  readonly containerRef: RefObject<HTMLPreElement | null>;
  readonly cursor: GuidedCodeCursorTarget | null;
  readonly frame: StagedCodeFrame;
}) {
  const { containerRef, cursor, frame } = options;
  const [layout, setLayout] = useState<GuidedCursorLayout | null>(null);
  const layoutRef = useRef<GuidedCursorLayout | null>(null);

  const publish = useCallback((next: GuidedCursorLayout | null) => {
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
    const end = Math.max(start + 1, start + cursor.length);
    const textRect = measureTextRange(lineElement, start, end) ?? lineRect;
    const left = textRect.left - containerRect.left;
    const height = Math.max(2, textRect.height);
    publish({
      x: left + Math.max(2, textRect.width) / 2 - CURSOR_TIP_INSET,
      y:
        textRect.top -
        containerRect.top +
        height +
        CURSOR_BELOW_LINE -
        CURSOR_TIP_INSET,
    });
  }, [containerRef, cursor, publish]);

  useLayoutEffect(() => {
    measure();
    const startedAt = performance.now();

    const tick = () => {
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
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- listed above intentionally
  }, [containerRef, frame, measure]);

  return layout;
}

function lineOpacity(visible: boolean, dimmed: boolean) {
  if (!visible) {
    return 0;
  }

  return dimmed ? DIM_OPACITY : 1;
}

function renderLineContent(
  line: StagedCodeLine,
  tokens: GuidedStageLine | undefined
) {
  if (tokens === undefined) {
    return line.text === "" ? "\u00A0" : line.text;
  }

  if (tokens.spans.length === 0) {
    return "\u00A0";
  }

  return tokens.spans.map((span, spanIndex) => (
    <span
      className="shiki-dark-bg shiki-dark-text"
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

const CodeStageLine = memo(
  ({
    animateEntry,
    dimmed,
    line,
    lineHeight,
    lineNumber,
    reducedMotion,
    tokens,
  }: CodeStageLineProps) => {
    const moveTransition = reducedMotion ? REDUCED_TRANSITION : LINE_TRANSITION;

    const fadeTransition = reducedMotion
      ? REDUCED_TRANSITION
      : LINE_OPACITY_TRANSITION;

    const opacity = lineOpacity(line.visible, dimmed);
    const blurred = line.visible ? "blur(0px)" : LINE_BLUR;

    const lineStyle: GuidedLineStyle = {
      "--guided-line-height": `${lineHeight}px`,
    };

    return (
      <m.div
        animate={{ opacity, y: line.y }}
        aria-hidden={line.visible ? undefined : true}
        className="guided-line-height absolute top-0 left-0 w-full"
        data-guided-line={line.visible ? lineNumber : undefined}
        initial={animateEntry ? { opacity: 0, y: line.y } : false}
        style={lineStyle}
        transition={{ opacity: fadeTransition, y: moveTransition }}
      >
        <m.span
          animate={{ filter: blurred }}
          className="block whitespace-pre"
          initial={animateEntry ? { filter: LINE_BLUR } : false}
          transition={{ filter: moveTransition }}
        >
          {renderLineContent(line, tokens)}
        </m.span>
      </m.div>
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
}) {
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
  const [painted, setPainted] = useState(false);
  // oxlint-disable-next-line react-doctor/rendering-hydration-no-flicker -- flipping the entry-animation flag after the first commit is the point
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- flipping the entry-animation flag after the first commit is the point
    setPainted(true);
  }, []);

  useLayoutEffect(() => {
    const container = codeRef.current;
    let cancelled = false;

    if (container !== null) {
      const measure = () => {
        const parsed = Number(getComputedStyle(container).lineHeight);

        if (Number.isFinite(parsed) && parsed > 0) {
          setLineHeight(parsed);
        }
      };

      measure();
      void (async () => {
        await document.fonts?.ready;

        if (!cancelled) {
          measure();
        }
      })();
    }

    return () => {
      cancelled = true;
    };
  }, []);

  useLayoutEffect(() => {
    const next = nextCodeFrame(frameRef.current, props.source, lineHeight);
    frameRef.current = next;
    setFrame(next);
  }, [lineHeight, props.source]);

  useEffect(() => {
    let cancelled = false;

    const applyTokens = (result: TokenizedCode) => {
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

    const cachedTokens = highlightCode(props.source, props.language);

    if (cachedTokens !== null) {
      applyTokens(cachedTokens);
    }

    highlightCode(props.source, props.language, applyTokens);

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
  let widestLine = "";

  for (const line of visibleLines) {
    if (line.text.length > widestLine.length) {
      widestLine = line.text;
    }
  }

  const cursorTransition = prefersReducedMotion
    ? { duration: 0.01 }
    : { type: "spring" as const, visualDuration: 0.5, bounce: 0.35 };

  const paletteStyle: ShikiPaletteStyle | undefined =
    palette === null
      ? undefined
      : {
          "--shiki-dark": palette.fg,
          "--shiki-dark-bg": palette.bg,
          "--shiki-palette-bg": palette.bg,
          "--shiki-palette-fg": palette.fg,
        };

  const containerHeightStyle: GuidedContainerStyle = {
    "--guided-container-height": `${frame.visibleCount * lineHeight}px`,
  };

  return (
    <LazyMotion features={domAnimation}>
      <div className="flex min-w-0 flex-1 overflow-x-auto">
        <pre
          className={`shiki-dark-bg shiki-dark-text relative m-auto w-max rounded-sm p-4 pb-10 font-mono text-lg leading-8 ${palette === null ? "" : "shiki-palette"}`}
          ref={codeRef}
          style={paletteStyle}
        >
          <div
            aria-hidden="true"
            className="invisible h-0 overflow-hidden whitespace-pre"
          >
            {widestLine === "" ? "\u00A0" : widestLine}
          </div>
          <m.div
            className="guided-container-height relative"
            initial={false}
            layout
            style={containerHeightStyle}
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
          </m.div>
          <AnimatePresence>
            {cursorLayout === null ? null : (
              <m.span
                animate={{
                  filter: "blur(0px)",
                  opacity: 1,
                  scale: 1,
                  x: cursorLayout.x,
                  y: cursorLayout.y,
                }}
                aria-hidden="true"
                className="guided-cursor-size text-foreground pointer-events-none absolute top-0 left-0 z-20"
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
                transition={cursorTransition}
              >
                <MousePointer2
                  aria-hidden="true"
                  className="guided-cursor-shadow size-6"
                  fill="currentColor"
                  strokeWidth={1.5}
                />
              </m.span>
            )}
          </AnimatePresence>
        </pre>
      </div>
    </LazyMotion>
  );
}
