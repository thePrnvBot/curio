import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { user } from "./auth";

/** Structured content shown in the center pane of a course lesson page.
 * One variant per lesson kind; the UI renders each variant differently. */
export interface VideoLessonContent {
  readonly kind: "video";
  /** Teaching prose shown alongside the video slot. */
  readonly body: string;
  /** Embeddable video URL (video lessons embed a verified YouTube watch link). */
  readonly videoUrl?: string | undefined;
}

export interface CardLessonContent {
  readonly kind: "cards";
  /** Optionally introduce the cards above the deck. */
  readonly body?: string | undefined;
  readonly cards: readonly { readonly title: string; readonly body: string }[];
}

export interface AnimationLessonContent {
  readonly kind: "animation";
  /** Prose explaining what the animation demonstrates. */
  readonly body: string;
  /** Self-contained HTML document rendered in a sandboxed iframe. */
  readonly html: string;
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
}

export type LessonContent =
  | VideoLessonContent
  | CardLessonContent
  | AnimationLessonContent
  | RecapLessonContent
  | GuidedExplanationLessonContent;

export const course = pgTable(
  "course",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    // "active" until the user finishes or discards it
    status: text("status").notNull().default("active"),
    lessonCount: integer("lesson_count").notNull().default(0),
    completedLessonCount: integer("completed_lesson_count")
      .notNull()
      .default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    // Course list: a user's courses, most recently active first.
    index("course_userId_updatedAt_idx").on(
      table.userId,
      table.updatedAt.desc()
    ),
    check(
      "course_lesson_count_nonnegative_check",
      sql`${table.lessonCount} >= 0`
    ),
    check(
      "course_completed_lesson_count_nonnegative_check",
      sql`${table.completedLessonCount} >= 0`
    ),
    // Legacy rows can predate this invariant, so the migration normalizes
    // completed counts before the constraint lands.
    check(
      "course_completed_lte_lesson_count_check",
      sql`${table.completedLessonCount} <= ${table.lessonCount}`
    ),
  ]
);

/** Sidebar headings in the course page: lessons are grouped beneath them. */
export const courseSection = pgTable(
  "course_section",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => course.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    title: text("title").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    // Section list: one course's sections in authored order.
    index("course_section_courseId_position_idx").on(
      table.courseId,
      table.position
    ),
  ]
);

export const courseLesson = pgTable(
  "course_lesson",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => course.id, { onDelete: "cascade" }),
    // Lessons created before sections existed are grouped into an implicit
    // first section by the course detail reader (null sectionId), and a
    // deleted section detaches its lessons back into that group instead of
    // destroying them.
    sectionId: text("section_id").references(() => courseSection.id, {
      onDelete: "set null",
    }),
    // 1-based display order within its section.
    position: integer("position").notNull(),
    // Plain text by design: the reader degrades unknown legacy kinds
    // instead of rejecting the row, so no CHECK constraint here (same
    // rationale as chat_message.role).
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    content: jsonb("content").$type<LessonContent>(),
    // Set when the background generator fails for this lesson; cleared when
    // a retry is scheduled or the content lands. Lets the course page show a
    // retryable failure instead of pretending generation is still running.
    generationFailedAt: timestamp("generation_failed_at"),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    // Lesson list: one course's lessons in authored order.
    index("course_lesson_courseId_position_idx").on(
      table.courseId,
      table.position
    ),
    // Detached lessons are re-read by section, so keep the set-null FK
    // lookup cheap.
    index("course_lesson_sectionId_idx").on(table.sectionId),
    check("course_lesson_position_positive_check", sql`${table.position} > 0`),
  ]
);

export const courseBadge = pgTable(
  "course_badge",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    courseId: text("course_id").references(() => course.id, {
      onDelete: "set null",
    }),
    label: text("label").notNull(),
    earnedAt: timestamp("earned_at").defaultNow().notNull(),
  },
  (table) => [
    // Badge shelf: a user's badges, newest first.
    index("course_badge_userId_earnedAt_idx").on(
      table.userId,
      table.earnedAt.desc()
    ),
    // Badges survive their course (set-null FK); course-only lookups —
    // "has this course been earned?" — go through this index, since the
    // (user_id, course_id) unique index does not serve them.
    index("course_badge_courseId_idx").on(table.courseId),
    // A course is earned once; repeated completion must not mint duplicates.
    uniqueIndex("course_badge_user_course_idx").on(
      table.userId,
      table.courseId
    ),
  ]
);
