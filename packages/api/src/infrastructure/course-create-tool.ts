import { tool } from "ai";
import type { ToolSet } from "ai";
import { z } from "zod";

import { COURSE_LESSON_KIND_DETAILS } from "../domain/course";
import type { CourseLessonKind } from "../domain/course";
import { normalizeModuleKinds } from "../domain/learning-preferences";
import { lessonContentSchema } from "../domain/lesson-content";
import type { LessonContentToolPayload } from "../domain/lesson-content";

export const CREATE_COURSE_TOOL_NAME = "create_course";
export const CREATE_LESSON_TOOL_NAME = "create_lesson";

/**
 * One create_lesson call per lesson leaves 10 of the Director's 60 generation
 * steps for scaffold creation, research, retries and the final response.
 */
const MAX_COURSE_LESSONS = 50;

export interface CourseToolOptions {
  /** Module kinds the learner allows; defaults to every kind. */
  readonly moduleKinds?: readonly CourseLessonKind[] | undefined;
}

/**
 * Chunked creation: `create_course` carries an outline (no lesson content)
 * and persists the course shell immediately; `create_lesson` streams each
 * lesson's finished content in a follow-up call, so the learner's course
 * page builds up live instead of one giant generation.
 */
export interface CourseChunkPlanToolSection {
  readonly lessons: readonly {
    readonly kind: CourseLessonKind;
    readonly title: string;
  }[];
  readonly title: string;
}

export interface CourseChunkPlanToolRequest {
  readonly description: string | undefined;
  readonly sections: readonly CourseChunkPlanToolSection[];
  readonly title: string;
}

export interface CourseScaffoldToolResult {
  readonly course: {
    readonly id: string;
    readonly lessonCount: number;
    readonly title: string;
  };
  readonly lessons: readonly {
    readonly courseId: string;
    readonly id: string;
    readonly kind: CourseLessonKind;
    readonly position: number;
    readonly sectionTitle: string;
    readonly title: string;
  }[];
}

export interface CreateLessonToolRequest {
  readonly content: LessonContentToolPayload;
  readonly courseId: string;
  readonly lessonId: string;
}

export interface CreateLessonToolResult {
  readonly done: boolean;
  readonly lessonId: string;
  readonly position: number;
  readonly title: string;
}

/**
 * Wires the Director's chunked course creation into the chat toolset. The
 * callbacks are provided by the web app, which scopes the CourseStore to the
 * logged-in user through the Curio runtime.
 */
export function createCourseTool(
  chunks: {
    createScopedCourseLesson: (
      createLessonRequest: CreateLessonToolRequest
    ) => Promise<CreateLessonToolResult>;
    createScopedCourseScaffold: (
      planRequest: CourseChunkPlanToolRequest
    ) => Promise<CourseScaffoldToolResult>;
  },
  options: CourseToolOptions = {}
): ToolSet {
  // The learner's settings decide which module kinds a course may contain. The
  // enum is the hard guard: a disabled kind fails validation before anything is
  // written, so the Director has to re-plan with an allowed one.
  const moduleKinds = normalizeModuleKinds(options.moduleKinds);
  const allowedKinds = moduleKinds as [CourseLessonKind, ...CourseLessonKind[]];
  const kindMenu = moduleKinds
    .map((kind) => `'${kind}' (${COURSE_LESSON_KIND_DETAILS[kind].summary})`)
    .join(", ");
  return {
    [CREATE_COURSE_TOOL_NAME]: tool({
      description:
        "Step 1 of course creation: register the course SKELETON - just the " +
        "outline. Use it when the user asks to learn something or asks for a " +
        "course. Plan 3 to 6 sections (each a coherent theme) holding 8 to 12 " +
        "lessons total, and never more than 50 across all sections, using only " +
        "these module kinds: " +
        `${kindMenu}. The learner chose this set in Settings: never plan a ` +
        "lesson with any other kind. This call must NOT contain lesson content. " +
        "Immediately afterwards call create_lesson once per lesson id IN ORDER, " +
        "passing the finished content for that lesson each time, until every " +
        "lesson is filled; then tell the user the course is ready in the Courses tab.",
      execute: (input) => chunks.createScopedCourseScaffold(input),
      inputSchema: z
        .object({
          description: z
            .string()
            .min(1)
            .max(2000)
            .describe("One or two sentences describing what the course covers"),
          sections: z
            .array(
              z.object({
                lessons: z
                  .array(
                    z.object({
                      kind: z
                        .enum(allowedKinds)
                        .describe(
                          `How this lesson will be delivered; one of: ${moduleKinds.join(", ")}`
                        ),
                      title: z
                        .string()
                        .min(1)
                        .max(200)
                        .describe(
                          "Concrete lesson title, e.g. 'Recap: naming rules'"
                        ),
                    })
                  )
                  .min(1)
                  .max(20),
                title: z
                  .string()
                  .min(1)
                  .max(200)
                  .describe("Sidebar heading, e.g. 'Foundations'"),
              })
            )
            .min(1)
            .max(12)
            .describe(
              "Ordered course sections; each holds the lessons beneath that heading"
            ),
          title: z
            .string()
            .min(1)
            .max(200)
            .describe("Short course title, e.g. 'Prompt Engineering Basics'"),
        })
        .superRefine((input, refineContext) => {
          const lessonCount = input.sections.reduce(
            (total, section) => total + section.lessons.length,
            0
          );
          if (lessonCount > MAX_COURSE_LESSONS) {
            refineContext.addIssue({
              code: "custom",
              message: `Course outlines can contain at most ${MAX_COURSE_LESSONS} lessons total; received ${lessonCount}. Split the material into smaller courses.`,
              path: ["sections"],
            });
          }
        }),
    }),
    [CREATE_LESSON_TOOL_NAME]: tool({
      description:
        "Step 2 of course creation: fill ONE lesson (by id from create_course) " +
        "with its finished content. Call once per lesson, in order. " +
        "Pass content as a JSON object. If a provider wraps it as a string, " +
        "the string must contain valid JSON matching the lesson content shape. " +
        "Guided-explanation code steps need visual.focus: 1-based lines counted " +
        "from the first line of the excerpt, plus cursor.token copied verbatim " +
        "from the code (the UI locates that exact text; line/column are only " +
        "fallbacks). For a walkthrough that reuses one code excerpt, set " +
        "content.code once and omit visual.source from each step; steps then " +
        "only need narration and visual.focus, which keeps the tool call small. " +
        "Video lessons are never shipped without a video: call find_video first, " +
        "verify the chosen candidate with verify_video, then pass its watch URL " +
        "as content.videoUrl. Never invent or guess a YouTube id. " +
        "Write narration as plain spoken sentences without markdown, backticks " +
        "or literal operator symbols.",
      execute: (input) => {
        const content =
          typeof input.content === "string"
            ? lessonContentSchema.parse(JSON.parse(input.content) as unknown)
            : input.content;
        return chunks.createScopedCourseLesson({ ...input, content });
      },
      inputSchema: z.object({
        content: z.union([lessonContentSchema, z.string()]),
        courseId: z.string().min(1).max(64),
        lessonId: z.string().min(1).max(64),
      }),
    }),
  };
}
