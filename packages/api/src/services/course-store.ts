import type { Effect } from "effect";
import { Context } from "effect";

import type {
  BadgeAwardInput,
  BadgeNotFound,
  CourseBadgeRecord,
  CourseChunkPlanInput,
  CourseDeletionInput,
  CourseDetail,
  CourseLessonContentInput,
  CourseLessonDetail,
  CourseLessonLookupInput,
  CourseLessonWrittenResult,
  CourseLookupInput,
  CourseNotFound,
  CourseOperationFailed,
  CourseScaffoldResult,
  CourseSummary,
  BadgeDeletionInput,
  LessonCompletionInput,
  LessonCompletionResult,
  LessonGenerationFailureInput,
  LessonNotFound,
} from "../domain/course";

/** Storage for courses, sections, lessons and badges. */
export interface CourseStoreContract {
  readonly listCourses: () => Effect.Effect<
    readonly CourseSummary[],
    CourseOperationFailed
  >;
  readonly listBadges: () => Effect.Effect<
    readonly CourseBadgeRecord[],
    CourseOperationFailed
  >;
  readonly deleteCourse: (
    deletion: CourseDeletionInput
  ) => Effect.Effect<void, CourseNotFound | CourseOperationFailed>;
  /** Streamed creation, step 1: persist the outline (title + section +
   * lesson shells without content) and hand back the lesson identifiers the
   * model fills one `create_lesson` call at a time. */
  readonly createCourseScaffold: (
    planInput: CourseChunkPlanInput
  ) => Effect.Effect<CourseScaffoldResult, CourseOperationFailed>;
  /** Streamed creation, step 2..N: fill one lesson's finished content. */
  readonly writeCourseLessonContent: (
    writeInput: CourseLessonContentInput
  ) => Effect.Effect<
    CourseLessonWrittenResult,
    CourseNotFound | LessonNotFound | CourseOperationFailed
  >;
  /** Sidebar structure for the course page. */
  readonly getCourseStructure: (
    lookup: CourseLookupInput
  ) => Effect.Effect<CourseDetail, CourseNotFound | CourseOperationFailed>;
  readonly getLesson: (
    lookup: CourseLessonLookupInput
  ) => Effect.Effect<
    CourseLessonDetail,
    CourseNotFound | LessonNotFound | CourseOperationFailed
  >;
  /** Records or clears the background-generation failure flag for a lesson. */
  readonly setLessonGenerationFailed: (
    failureInput: LessonGenerationFailureInput
  ) => Effect.Effect<
    void,
    CourseNotFound | LessonNotFound | CourseOperationFailed
  >;
  readonly completeLesson: (
    completionInput: LessonCompletionInput
  ) => Effect.Effect<
    LessonCompletionResult,
    CourseNotFound | LessonNotFound | CourseOperationFailed
  >;
  readonly awardBadge: (
    awardInput: BadgeAwardInput
  ) => Effect.Effect<
    CourseBadgeRecord,
    CourseNotFound | CourseOperationFailed
  >;
  readonly deleteBadge: (
    deletion: BadgeDeletionInput
  ) => Effect.Effect<void, BadgeNotFound | CourseOperationFailed>;
}

export class CourseStore extends Context.Service<
  CourseStore,
  CourseStoreContract
>()("curio/CourseStore") {}
