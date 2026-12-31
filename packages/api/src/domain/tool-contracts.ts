import { z } from "zod";

import { COURSE_LESSON_KINDS } from "./course";
import { CourseIdSchema, LessonIdSchema } from "./ids";

/**
 * Browser-safe tool names and wire contracts. AI tool input schemas and the
 * client's tool-part decoders both read from this module so a payload shape
 * has one definition.
 */
export const ASK_USER_TOOL_NAME = "ask_user";
export const CREATE_COURSE_TOOL_NAME = "create_course";
export const CREATE_LESSON_TOOL_NAME = "create_lesson";
export const CREATE_ARTIFACT_TOOL_NAME = "create_artifact";
export const WEB_SEARCH_TOOL_NAME = "web_search";
export const WEB_READ_TOOL_NAME = "web_read";
export const FIND_VIDEO_TOOL_NAME = "find_video";
export const VERIFY_VIDEO_TOOL_NAME = "verify_video";
export const START_RABBIT_HOLE_TOOL_NAME = "start_rabbit_hole";

export const askUserInputSchema = z.object({
  intro: z
    .string()
    .min(1)
    .max(300)
    .describe(
      "One short sentence explaining why you are asking, addressed to the learner"
    ),
  questions: z
    .array(
      z.object({
        options: z
          .array(z.string().min(1).max(80))
          .min(2)
          .max(4)
          .describe("Short, mutually exclusive answer options"),
        question: z
          .string()
          .min(1)
          .max(200)
          .describe("One complete question the learner can read quickly"),
      })
    )
    .min(1)
    .max(4)
    .describe("The questions to ask"),
});

export type AskUserInput = z.infer<typeof askUserInputSchema>;

export const MAX_ARTIFACT_CONTENT_CHARACTERS = 60_000;
export const MAX_ARTIFACT_FILENAME_CHARACTERS = 200;
export const MAX_ARTIFACT_TITLE_CHARACTERS = 120;

export const artifactCreateInputSchema = z.object({
  content: z
    .string()
    .min(1)
    .max(
      MAX_ARTIFACT_CONTENT_CHARACTERS,
      "The artifact document is too large. Build a compact, self-contained page — at most 60,000 characters — with no inlined images, fonts or datasets."
    )
    .describe(
      "The complete interactive HTML document using the strict .page/.toolbar/live-surface layout, baseline primitives and design tokens. Keep visible text to a short title and at most one instruction line."
    ),
  filename: z
    .string()
    .min(1)
    .max(MAX_ARTIFACT_FILENAME_CHARACTERS)
    .describe(
      "Entry filename, e.g. lab.html, tuner.html, simulator.html, planner.html"
    ),
  mediaType: z
    .string()
    .optional()
    .describe("Optional IANA media type; only text/html is accepted"),
  title: z
    .string()
    .min(1)
    .max(MAX_ARTIFACT_TITLE_CHARACTERS)
    .describe("Human-facing artifact title"),
});

export const generationMetadataSchema = z.object({
  promptVersion: z.string().min(1),
  schemaVersion: z.number().int().positive(),
});

export const artifactCreateOutputSchema = z.object({
  artifact: z.object({
    filename: z.string().min(1).max(MAX_ARTIFACT_FILENAME_CHARACTERS),
    generation: generationMetadataSchema.optional(),
    mediaType: z.string().min(1),
    title: z.string().min(1).max(MAX_ARTIFACT_TITLE_CHARACTERS),
  }),
});

export const artifactPayloadSchema = z.object({
  content: z.string(),
  filename: z.string().optional(),
  mediaType: z.string().optional(),
  reviewUrl: z.string().optional(),
  summary: z.string().optional(),
  title: z.string().optional(),
});

export const artifactToolInputViewSchema = z.object({
  filename: z.string().optional(),
  mediaType: z.string().optional(),
  title: z.string().optional(),
});

export const inlineArtifactViewSchema = z.object({
  mediaType: z.string().optional(),
  title: z.string().optional(),
});

export const artifactHeightProbeSchema = z.object({
  height: z.number(),
  type: z.literal("curio-artifact-height"),
});

export const courseCreatedViewSchema = z.object({
  course: z.object({
    id: z.string().optional(),
    lessonCount: z.number(),
    title: z.string(),
  }),
});

export const lessonChunkOutputSchema = z.object({
  done: z.literal(true),
  position: z.number().optional(),
  title: z.string().optional(),
});

export const courseScaffoldResultSchema = z.object({
  course: z.object({
    id: z.string().min(1),
    lessonCount: z.number().int().nonnegative(),
    title: z.string(),
  }),
  lessons: z.array(
    z.object({
      courseId: z.string().min(1),
      id: z.string().min(1),
      kind: z.enum(COURSE_LESSON_KINDS),
      position: z.number().int().positive(),
      sectionTitle: z.string(),
      title: z.string(),
    })
  ),
});

export const createLessonResultSchema = z.object({
  done: z.boolean(),
  lessonId: z.string().min(1),
  position: z.number().int().positive(),
  title: z.string(),
});

export const webSearchToolInputSchema = z.object({
  freshness: z
    .enum(["any", "day", "week", "month", "year"])
    .optional()
    .describe(
      "Restrict to recently indexed pages; useful when researching version numbers, releases or news"
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(8)
    .optional()
    .describe("How many results to return (default 5)"),
  query: z
    .string()
    .min(1)
    .max(400)
    .describe("Web-search query, plain keywords work best"),
});

export const webSearchResultSchema = z.object({
  snippet: z.string(),
  title: z.string(),
  url: z.string(),
});

export const webSearchToolOutputSchema = z.object({
  blocked: z.boolean().optional(),
  error: z.string().optional(),
  note: z.string().optional(),
  results: z.array(webSearchResultSchema).optional(),
});

export const webReadToolInputSchema = z.object({
  selector: z
    .string()
    .max(200)
    .optional()
    .describe(
      "Optional CSS selector to narrow extraction to one region, e.g. 'main' or 'article'; skips nav, sidebars and footers"
    ),
  url: z.string().min(8).max(2000).describe("Page URL to read"),
});

export const webReadToolOutputSchema = z.object({
  error: z.string().optional(),
  markdown: z.string().optional(),
  note: z.string().optional(),
  truncated: z.boolean().optional(),
  url: z.string().optional(),
});

export const findVideoToolInputSchema = z.object({
  query: z
    .string()
    .min(1)
    .max(300)
    .describe(
      "What the lesson is about, e.g. 'React useEffect cleanup tutorial'"
    ),
});

export const verifyVideoToolInputSchema = z.object({
  url: z
    .string()
    .min(8)
    .max(2000)
    .describe(
      "YouTube video URL to verify, taken from find_video or a web_search result"
    ),
});

export const videoToolResultSchema = z.object({
  channel: z.string(),
  description: z.string().nullable(),
  durationSeconds: z.number().nullable(),
  publishedAt: z.string().nullable(),
  title: z.string(),
  url: z.string(),
  views: z.number().nullable(),
});

export const findVideoToolOutputSchema = z.object({
  results: z.array(videoToolResultSchema),
});

export const verifyVideoToolOutputSchema = z.union([
  videoToolResultSchema,
  z.object({ error: z.string() }),
]);

export const startRabbitHoleInputSchema = z.object({
  seedUrls: z
    .array(z.string().min(4).max(2000))
    .max(4)
    .optional()
    .describe(
      "Optional pages to open first, e.g. results from an earlier web_search. Prefer 1-3 strong sources."
    ),
  topic: z
    .string()
    .min(1)
    .max(400)
    .optional()
    .describe(
      "What the learner wants to explore in a sentence or two. Used as the digest heading and to keep the session focused."
    ),
});

export const startRabbitHoleOutputSchema = z.object({
  message: z.string(),
  sessionId: z.string().nullable(),
  status: z.enum(["ready", "unavailable"]),
  topic: z.string().nullable().optional(),
});

/** Shared course tool input id contract. */
export const courseLessonToolInputSchema = z.object({
  courseId: CourseIdSchema,
  lessonId: LessonIdSchema,
});
