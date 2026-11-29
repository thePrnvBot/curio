import type {
  GuidedExplanationCursor,
  GuidedExplanationFocus,
  LessonContent,
} from "@curio/db/schema/course";
import { z } from "zod";

/**
 * The lesson content shape lives in this file exactly once: the AI SDK tool
 * and the structured-output lesson generator consume the schema, routers
 * validate request bodies against it, and `LessonContentToolPayload` derives
 * from it — so every consumer of the shape can never drift apart.
 */

const teachingProse = z
  .string()
  .min(1)
  .max(8000)
  .describe("Teaching prose in markdown");

const videoContent = z.object({
  kind: z.literal("video"),
  body: teachingProse,
  videoUrl: z
    .string()
    .min(1)
    .max(2000)
    .optional()
    .describe(
      "Embedded lesson video. REQUIRED for video lessons: a real YouTube watch URL found with find_video and verified with verify_video (popular, on-topic, factually current) - never a guessed id"
    ),
});

const cardsContent = z.object({
  kind: z.literal("cards"),
  body: teachingProse.optional(),
  cards: z
    .array(
      z.object({
        body: z.string().min(1).max(2000),
        title: z.string().min(1).max(200),
      })
    )
    .min(1)
    .max(10),
});

const animationContent = z.object({
  kind: z.literal("animation"),
  body: teachingProse,
  html: z
    .string()
    .min(1)
    .max(60_000)
    .describe(
      "Self-contained HTML document (inline styles/scripts) that plays the teaching animation"
    ),
});

const recapContent = z.object({
  kind: z.literal("recap"),
  questions: z
    .array(
      z.object({
        answerIndex: z.number().int().min(0).max(9),
        explanation: z.string().max(2000).optional(),
        options: z.array(z.string().min(1).max(300)).min(2).max(6),
        prompt: z.string().min(1).max(500),
      })
    )
    .min(1)
    .max(10),
});

const guidedCursor = z.object({
  column: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe(
      "Fallback 1-based character column. Set token instead whenever possible; a miscounted column is snapped to the nearest token"
    ),
  length: z
    .number()
    .int()
    .min(0)
    .max(200)
    .optional()
    .describe(
      "Fallback number of characters the cursor points at. Ignored when token is found"
    ),
  line: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe(
      "Fallback 1-based line for the cursor; defaults to the first focused line"
    ),
  token: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe(
      "Exact code text the cursor should point at, copied verbatim from the excerpt - e.g. 'unknown' or 'error.message'. PREFERRED over line/column counting because the UI locates this text itself"
    ),
});

const guidedCode = z
  .object({
    language: z
      .string()
      .max(40)
      .optional()
      .describe("Syntax hint for the shared code excerpt, e.g. 'typescript'"),
    source: z
      .string()
      .min(1)
      .max(8000)
      .describe(
        "Shared code excerpt for a walkthrough that reuses one excerpt across steps. Prefer this over repeating visual.source in every step."
      ),
  })
  .describe(
    "Optional shared code excerpt inherited by steps that omit visual.source"
  );

const guidedFocus = z.object({
  cursor: guidedCursor.optional(),
  lines: z
    .array(z.number().int().min(1).max(200))
    .min(1)
    .max(8)
    .describe(
      "1-based line numbers the narration is explaining right now, counted from the first line of the code excerpt (blank lines included). Usually exactly one line. Every other line dims"
    ),
});

const guidedExplanationContent = z
  .object({
    kind: z.literal("guided-explanation"),
    intro: z.string().max(2000).optional(),
    code: guidedCode.optional(),
    steps: z
      .array(
        z.object({
          durationMs: z.number().int().min(1000).max(600_000).optional(),
          narration: z
            .string()
            .min(1)
            .max(1200)
            .describe(
              "What the narrator says over this step - one or two plain spoken sentences. No markdown, backticks, bullets or literal operator strings; name code identifiers in natural language"
            ),
          visual: z.object({
            kind: z.enum(["code", "markdown"]),
            language: z
              .string()
              .max(40)
              .optional()
              .describe("Syntax hint for code visuals, e.g. 'typescript'"),
            source: z
              .string()
              .min(1)
              .max(8000)
              .optional()
              .describe(
                "What is on screen during this step: a code excerpt, formula, diagram source or structured notes that SUPPORT the narration. Never repeat narration text - the visual must add information the narration alone does not show. Code excerpts under 80 lines; if a markdown visual, prefer a short heading plus a table or code fence, not prose sentences from the narration. Omit this when content.code supplies the shared excerpt; that keeps walkthroughs small and keeps the stage mounted across steps"
              ),
            focus: guidedFocus
              .optional()
              .describe(
                "Code-only narration spotlight. REQUIRED for every code visual: name the 1-based line(s) the narration is on and set cursor.token to the exact code text being discussed, copied verbatim. The focused line stays bright while the rest dims"
              ),
          }),
        })
      )
      .min(2)
      .max(12)
      .describe(
        "3-10 sequential steps; each is one narration beat with a SHORT code excerpt or prose on screen. Split long walkthroughs into more steps instead of pasting large files"
      ),
  })
  .refine(
    (content) =>
      content.code !== undefined ||
      content.steps.every((step) => step.visual.source !== undefined),
    {
      message:
        "Guided explanation steps need visual.source unless content.code supplies a shared excerpt",
      path: ["steps"],
    }
  );

/** Structured content for one lesson: one variant per lesson kind. */
export const lessonContentSchema = z.discriminatedUnion("kind", [
  videoContent,
  cardsContent,
  animationContent,
  recapContent,
  guidedExplanationContent,
]);

/** Structured content payload for one lesson, validated by the schema above. */
export type LessonContentToolPayload = z.infer<typeof lessonContentSchema>;

/** All lesson kinds the store accepts; the single zod enum lives next to the
 * kind list in ./course. */
export { lessonKindSchema } from "./course";

/** 1-based lines and columns; storage rows are not schema-validated, so every
 * authored number is clamped into the excerpt before the player sees it. */
function clampInto(value: number, min: number, max: number): number {
  return Math.min(Math.max(Math.round(value), min), max);
}

function normalizeGuidedCursor(
  cursor: GuidedExplanationCursor | undefined,
  source: string,
  lines: readonly string[]
): GuidedExplanationCursor | undefined {
  if (cursor === undefined) {
    return undefined;
  }
  const lineCount = Math.max(lines.length, 1);
  const line = clampInto(cursor.line ?? 1, 1, lineCount);
  const lineText = lines[line - 1] ?? "";
  // A token the excerpt does not contain would pin the cursor nowhere, so it is
  // dropped and the runtime resolver falls back to the narration.
  const token =
    cursor.token !== undefined &&
    source.toLowerCase().includes(cursor.token.toLowerCase())
      ? cursor.token
      : undefined;
  const column =
    cursor.column === undefined
      ? undefined
      : clampInto(cursor.column, 1, Math.max(lineText.length + 1, 1));
  // A cursor with neither a findable token nor a column has no target left.
  if (token === undefined && column === undefined) {
    return undefined;
  }
  return {
    column,
    length:
      cursor.length === undefined
        ? undefined
        : clampInto(cursor.length, 0, Math.max(lineText.length, 1)),
    line,
    token,
  };
}

/**
 * Focus that points outside the excerpt is worse than no focus: the player
 * dims every line and the floating cursor never lands. Lines outside the
 * excerpt are dropped, the cursor is clamped to a real line, and a token the
 * source does not contain is removed so the narration-based resolver takes
 * over instead of a wrong target. Focus with no line left is dropped whole.
 */
export function normalizeGuidedFocus(
  focus: GuidedExplanationFocus | undefined,
  source: string
): GuidedExplanationFocus | undefined {
  if (focus === undefined) {
    return undefined;
  }
  const lines = source.split("\n");
  const lineCount = Math.max(lines.length, 1);
  const focusLines = [...new Set(focus.lines)]
    .filter((line) => line >= 1 && line <= lineCount)
    .toSorted((left, right) => left - right);
  if (focusLines.length === 0) {
    return undefined;
  }
  const cursor = normalizeGuidedCursor(focus.cursor, source, lines);
  return cursor === undefined
    ? { lines: focusLines }
    : { cursor, lines: focusLines };
}

/**
 * Maps a schema-validated content payload onto the stored `LessonContent`
 * shape (kinds normalize; optional fields get their stored defaults and
 * recap answers are clamped to their option list).
 */
export function toStoredLessonContent(
  rawContent: LessonContentToolPayload
): LessonContent {
  switch (rawContent.kind) {
    case "animation": {
      return {
        body: rawContent.body,
        html: rawContent.html,
        kind: "animation",
      };
    }
    case "cards": {
      return {
        body: rawContent.body,
        cards: rawContent.cards.map((card) => ({
          body: card.body,
          title: card.title,
        })),
        kind: "cards",
      };
    }
    case "guided-explanation": {
      return {
        intro: rawContent.intro,
        kind: "guided-explanation",
        steps: rawContent.steps.map((step) => {
          const source = step.visual.source ?? rawContent.code?.source;
          if (source === undefined) {
            throw new Error(
              "Guided explanation step is missing visual.source and content.code"
            );
          }
          return {
            durationMs: step.durationMs,
            narration: step.narration,
            visual: {
              focus:
                step.visual.focus === undefined
                  ? undefined
                  : normalizeGuidedFocus(
                      {
                        cursor: step.visual.focus.cursor,
                        lines: step.visual.focus.lines,
                      },
                      source
                    ),
              kind: step.visual.kind,
              language: step.visual.language ?? rawContent.code?.language,
              source,
            },
          };
        }),
      };
    }
    case "recap": {
      return {
        kind: "recap",
        questions: rawContent.questions.map((question) => ({
          answerIndex: Math.max(
            0,
            Math.min(question.answerIndex, question.options.length - 1)
          ),
          explanation: question.explanation,
          options: question.options,
          prompt: question.prompt,
        })),
      };
    }
    case "video": {
      return {
        body: rawContent.body,
        kind: "video",
        videoUrl: rawContent.videoUrl,
      };
    }
    // oxlint-disable-next-line eslint/default-case -- exhaustive union arm added for the lint rule; TS still rejects a missing kind as never
    default: {
      const unhandledKind: never = rawContent;
      return unhandledKind;
    }
  }
}
