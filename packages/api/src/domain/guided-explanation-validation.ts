import type {
  GuidedExplanationLessonContent,
  GuidedExplanationStep,
  GuidedExplanationVisual,
} from "@curio/db/schema/course";

/**
 * Content checks for a generated guided explanation.
 *
 * Effect Institute validates authored courses at build time and fails on any
 * annotation that matches nothing. Curio's author is the Director, so the same
 * checks run after generation: the runtime already clamps and falls back, but
 * these issues explain WHY a step lost its spotlight or why a lesson reads
 * badly, which is what a regeneration or a prompt fix needs to know.
 *
 * The checks are advisory by design — they never throw or mutate.
 */

export type GuidedExplanationIssueCode =
  | "too-few-steps"
  | "empty-narration"
  | "missing-source"
  | "missing-figure"
  | "missing-figure-pose"
  | "missing-code-focus"
  | "focus-line-out-of-range"
  | "cursor-token-not-found"
  | "visual-repeats-narration";

export interface GuidedExplanationIssue {
  readonly code: GuidedExplanationIssueCode;
  /** 0-based step the issue belongs to (0 for lesson-level issues). */
  readonly stepIndex: number;
  /** Human-readable detail, safe to log or feed back to the model. */
  readonly detail: string;
}

/** A guided explanation needs at least two beats to be a walkthrough. */
const MIN_STEPS = 2;

/** A visual line this long that also appears in the narration is a copy, not a
 * visual. Short lines ("return x") can legitimately be spoken. */
const REPEAT_MIN_CHARS = 24;

function normalize(text: string): string {
  return text.trim().replaceAll(/\s+/gu, " ");
}

function figureIssues(
  visual: GuidedExplanationVisual,
  hasFigure: boolean,
  stepIndex: number
): GuidedExplanationIssue[] {
  const issues: GuidedExplanationIssue[] = [];
  if (!hasFigure) {
    issues.push({
      code: "missing-figure",
      detail: `step ${stepIndex + 1} is a figure visual but the lesson has no shared content.figure`,
      stepIndex,
    });
  }
  if ((visual.pose ?? "").trim() === "") {
    issues.push({
      code: "missing-figure-pose",
      detail: `step ${stepIndex + 1} is a figure visual with no pose token, so the figure never moves`,
      stepIndex,
    });
  }
  return issues;
}

function visualIssues(
  visual: GuidedExplanationVisual,
  narration: string,
  stepIndex: number,
  hasFigure: boolean
): GuidedExplanationIssue[] {
  const issues: GuidedExplanationIssue[] = [];
  if (visual.kind === "figure") {
    return figureIssues(visual, hasFigure, stepIndex);
  }
  const source = visual.source ?? "";

  if (normalize(source) === "") {
    issues.push({
      code: "missing-source",
      detail: `step ${stepIndex + 1} has an empty ${visual.kind} visual`,
      stepIndex,
    });
    return issues;
  }

  if (visual.kind === "code") {
    const lineCount = Math.max(source.split("\n").length, 1);
    const { focus } = visual;
    if (focus === undefined || focus.lines.length === 0) {
      issues.push({
        code: "missing-code-focus",
        detail: `step ${stepIndex + 1} has code but no focus lines, so every line dims equally`,
        stepIndex,
      });
    } else {
      const outOfRange = focus.lines.filter(
        (line) => line < 1 || line > lineCount
      );
      if (outOfRange.length > 0) {
        issues.push({
          code: "focus-line-out-of-range",
          detail: `step ${stepIndex + 1} focuses line(s) ${outOfRange.join(
            ", "
          )} of a ${lineCount}-line excerpt`,
          stepIndex,
        });
      }
      const token = focus.cursor?.token;
      if (
        token !== undefined &&
        token.trim() !== "" &&
        !source.toLowerCase().includes(token.toLowerCase())
      ) {
        issues.push({
          code: "cursor-token-not-found",
          detail: `step ${stepIndex + 1} cursor token "${token}" is not in the excerpt`,
          stepIndex,
        });
      }
    }
  }

  const spoken = normalize(narration).toLowerCase();
  if (spoken !== "") {
    const repeated = source
      .split("\n")
      .map((line) => normalize(line))
      .find(
        (line) =>
          line.length >= REPEAT_MIN_CHARS && spoken.includes(line.toLowerCase())
      );
    if (repeated !== undefined) {
      issues.push({
        code: "visual-repeats-narration",
        detail: `step ${stepIndex + 1} repeats narration in the visual: "${repeated.slice(
          0,
          60
        )}"`,
        stepIndex,
      });
    }
  }

  return issues;
}

function stepIssues(
  step: GuidedExplanationStep,
  stepIndex: number,
  hasFigure: boolean
): GuidedExplanationIssue[] {
  const issues: GuidedExplanationIssue[] = [];
  if (normalize(step.narration) === "") {
    issues.push({
      code: "empty-narration",
      detail: `step ${stepIndex + 1} has no narration`,
      stepIndex,
    });
  }
  return [
    ...issues,
    ...visualIssues(step.visual, step.narration, stepIndex, hasFigure),
  ];
}

/** Every issue the content has, in step order. Empty means it is usable. */
export function validateGuidedExplanation(
  content: GuidedExplanationLessonContent
): readonly GuidedExplanationIssue[] {
  const issues: GuidedExplanationIssue[] = [];
  if (content.steps.length < MIN_STEPS) {
    issues.push({
      code: "too-few-steps",
      detail: `a guided explanation needs at least ${MIN_STEPS} steps, got ${content.steps.length}`,
      stepIndex: 0,
    });
  }
  const hasFigure = content.figure !== undefined;
  for (const [stepIndex, step] of content.steps.entries()) {
    issues.push(...stepIssues(step, stepIndex, hasFigure));
  }
  return issues;
}
