import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { currentTimestampMs, timestampMs } from "./columns";

export interface LessonGenerationMetadata {
  readonly promptVersion: string;
  readonly schemaVersion: number;
}

/** Structured content shown in the center pane of a course lesson page.
 * One variant per lesson kind; the UI renders each variant differently. */
export interface VideoLessonContent {
  readonly kind: "video";
  /** Teaching prose shown alongside the video slot. */
  readonly body: string;
  /** Embeddable video URL (video lessons embed a verified YouTube watch link). */
  readonly videoUrl?: string | undefined;
  readonly generation?: LessonGenerationMetadata | undefined;
}

export interface CardLessonContent {
  readonly kind: "cards";
  /** Optionally introduce the cards above the deck. */
  readonly body?: string | undefined;
  readonly cards: readonly { readonly title: string; readonly body: string }[];
  readonly generation?: LessonGenerationMetadata | undefined;
}

export interface AnimationLessonContent {
  readonly kind: "animation";
  /** Prose explaining what the animation demonstrates. */
  readonly body: string;
  /** Self-contained HTML document rendered in a sandboxed iframe. */
  readonly html: string;
  readonly generation?: LessonGenerationMetadata | undefined;
}

export interface RecapExercise {
  readonly prompt: string;
  readonly options: readonly string[];
  /** Zero-based index of the correct option. */
  readonly answerIndex: number;
  readonly explanation?: string | undefined;
}

export interface RecapLessonContent {
  readonly kind: "recap";
  readonly questions: readonly RecapExercise[];
  readonly generation?: LessonGenerationMetadata | undefined;
}

/** Where the floating cursor should point inside a code visual.
 * Columns and lines are 1-based, matching how authors count code. */
export interface GuidedExplanationCursor {
  /** Exact code text under the cursor, copied from the excerpt. Preferred
   * over counting columns because the UI locates the token itself. */
  readonly token?: string | undefined;
  /** 1-based line; defaults to the first focused line. */
  readonly line?: number | undefined;
  /** 1-based character column (fallback when `token` is absent). */
  readonly column?: number | undefined;
  /** Number of characters highlighted below the cursor. */
  readonly length?: number | undefined;
}

/** Effect-Institute-style code focus: the focused lines stay bright while the
 * rest of the excerpt dims, and the floating cursor travels to this range. */
export interface GuidedExplanationFocus {
  /** 1-based line numbers the narration is currently explaining. */
  readonly lines: readonly number[];
  readonly cursor?: GuidedExplanationCursor | undefined;
}

/** Shared Anatomy-style interactive figure for a guided explanation. The
 * player mounts it once in a sandboxed frame and sends each step's pose token,
 * so consecutive figure steps ease between poses instead of remounting. */
export interface GuidedExplanationFigure {
  /** Figure fragment: inline SVG markup, scoped styles and one inline script
   * defining `window.curioFigure = { setPose(pose) }`. Curio wraps it with the
   * Anatomy kit, theme tokens and the pose bridge. */
  readonly html: string;
  /** Human-readable figure title shown in the stage header. */
  readonly title?: string | undefined;
}

/** Narrated, step-sequenced explanation rendered one step per view.
 * Steps reveal code, prose or a figure pose in sync with the narration. */
export interface GuidedExplanationVisual {
  readonly kind: "code" | "markdown" | "figure";
  /** Syntax hint for code visuals. */
  readonly language?: string | undefined;
  /** Code or markdown source; figure steps get it from the shared figure. */
  readonly source?: string | undefined;
  /** Code-only spotlight for the line(s) and token being narrated. */
  readonly focus?: GuidedExplanationFocus | undefined;
  /** Figure-only pose token sent to the shared figure while this step plays. */
  readonly pose?: string | undefined;
}

export interface GuidedExplanationStep {
  readonly narration: string;
  readonly visual: GuidedExplanationVisual;
  /** Optional authored duration hint (ms); the player refines it. */
  readonly durationMs?: number | undefined;
}

export interface GuidedExplanationLessonContent {
  readonly kind: "guided-explanation";
  readonly intro?: string | undefined;
  /** Shared figure rendered by steps whose visual kind is "figure". */
  readonly figure?: GuidedExplanationFigure | undefined;
  readonly steps: readonly GuidedExplanationStep[];
  readonly generation?: LessonGenerationMetadata | undefined;
}

export type LessonContent =
  | VideoLessonContent
  | CardLessonContent
  | AnimationLessonContent
  | RecapLessonContent
  | GuidedExplanationLessonContent;

export const course = sqliteTable(
  "course",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("active"),
    lessonCount: integer("lesson_count").notNull().default(0),
    completedLessonCount: integer("completed_lesson_count")
      .notNull()
      .default(0),
    createdAt: timestampMs("created_at").default(currentTimestampMs()).notNull(),
    updatedAt: timestampMs("updated_at")
      .default(currentTimestampMs())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("course_updatedAt_idx").on(table.updatedAt),
    check(
      "course_lesson_count_nonnegative_check",
      sql`${table.lessonCount} >= 0`
    ),
    check(
      "course_completed_lesson_count_nonnegative_check",
      sql`${table.completedLessonCount} >= 0`
    ),
    check(
      "course_completed_lte_lesson_count_check",
      sql`${table.completedLessonCount} <= ${table.lessonCount}`
    ),
  ]
);

/** Sidebar headings in the course page: lessons are grouped beneath them. */
export const courseSection = sqliteTable(
  "course_section",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => course.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    title: text("title").notNull(),
    createdAt: timestampMs("created_at").default(currentTimestampMs()).notNull(),
  },
  (table) => [
    index("course_section_courseId_position_idx").on(
      table.courseId,
      table.position
    ),
  ]
);

export const courseLesson = sqliteTable(
  "course_lesson",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => course.id, { onDelete: "cascade" }),
    sectionId: text("section_id").references(() => courseSection.id, {
      onDelete: "set null",
    }),
    position: integer("position").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    content: text("content", { mode: "json" }).$type<LessonContent>(),
    generationFailedAt: timestampMs("generation_failed_at"),
    completedAt: timestampMs("completed_at"),
    createdAt: timestampMs("created_at").default(currentTimestampMs()).notNull(),
  },
  (table) => [
    index("course_lesson_courseId_position_idx").on(
      table.courseId,
      table.position
    ),
    index("course_lesson_sectionId_idx").on(table.sectionId),
    check("course_lesson_position_positive_check", sql`${table.position} > 0`),
  ]
);

export const courseBadge = sqliteTable(
  "course_badge",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id").references(() => course.id, {
      onDelete: "set null",
    }),
    label: text("label").notNull(),
    earnedAt: timestampMs("earned_at").default(currentTimestampMs()).notNull(),
  },
  (table) => [
    index("course_badge_earnedAt_idx").on(table.earnedAt),
    uniqueIndex("course_badge_courseId_idx").on(table.courseId),
  ]
);
