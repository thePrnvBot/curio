import type { Database } from "@curio/db";
import {
  course,
  courseBadge,
  courseLesson,
  courseSection,
} from "@curio/db/schema/course";
import type { LessonContent } from "@curio/db/schema/course";
import { asc, desc, eq, and, isNull, sql } from "drizzle-orm";
import { Effect } from "effect";

import {
  BadgeNotFound,
  CourseNotFound,
  CourseOperationFailed,
  normalizeCourseStatus,
  normalizeLessonKind,
  LessonNotFound,
} from "../domain/course";
import type {
  CourseBadgeRecord,
  CourseLessonSummary,
  CourseLessonWrittenResult,
  CourseDetail,
  CourseLessonDetail,
  CourseScaffoldResult,
  CourseSummary,
  LessonCompletionResult,
} from "../domain/course";
import type { CourseStoreContract } from "../services/course-store";
import { withStoreError } from "./store-errors";

interface CourseRow {
  readonly completedLessonCount: number;
  readonly createdAt: Date;
  readonly description: string;
  readonly id: string;
  readonly lessonCount: number;
  readonly status: string;
  readonly title: string;
  readonly updatedAt: Date;
}

interface CourseBadgeRow {
  readonly courseId: string | null;
  readonly earnedAt: Date;
  readonly id: string;
  readonly label: string;
}

interface CourseSectionRow {
  readonly id: string;
  readonly position: number;
  readonly title: string;
}

interface CourseLessonSummaryRow {
  readonly completedAt: Date | null;
  readonly generationFailedAt: Date | null;
  readonly hasContent: boolean;
  readonly id: string;
  readonly kind: string;
  readonly position: number;
  readonly title: string;
}

interface CourseLessonRow extends CourseLessonSummaryRow {
  readonly courseId: string;
  readonly sectionId: string | null;
}

interface CourseLessonContentRow extends CourseLessonRow {
  readonly content: LessonContent | null;
}

export function toCourseSummary(row: CourseRow) {
  const summary: CourseSummary = {
    completedLessonCount: row.completedLessonCount,
    createdAt: row.createdAt.toISOString(),
    description: row.description,
    id: row.id,
    lessonCount: row.lessonCount,
    status: normalizeCourseStatus(row.status),
    title: row.title,
    updatedAt: row.updatedAt.toISOString(),
  };

  return summary;
}

export function toBadgeRecord(row: CourseBadgeRow) {
  const record: CourseBadgeRecord = {
    courseId: row.courseId,
    earnedAt: row.earnedAt.toISOString(),
    id: row.id,
    label: row.label,
  };

  return record;
}

const isCourseNotFound = (cause: unknown): cause is CourseNotFound =>
  cause instanceof CourseNotFound;

const isLessonNotFound = (cause: unknown): cause is LessonNotFound =>
  cause instanceof LessonNotFound;

const isBadgeNotFound = (cause: unknown): cause is BadgeNotFound =>
  cause instanceof BadgeNotFound;

const isCourseOrLessonNotFound = (
  cause: unknown
): cause is CourseNotFound | LessonNotFound =>
  isCourseNotFound(cause) || isLessonNotFound(cause);

const withCourseError = (operation: string) =>
  withStoreError({
    errorConstructor: CourseOperationFailed,
    operation,
  });

const withCourseLookupError = <
  Preserved extends CourseNotFound | LessonNotFound | BadgeNotFound,
>(
  operation: string,
  isPreservedFailure: (cause: unknown) => cause is Preserved
) =>
  withStoreError({
    errorConstructor: CourseOperationFailed,
    isPreservedFailure,
    operation,
  });

function normalizeLessonPosition(value: number) {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

export function toLessonSummary(row: CourseLessonSummaryRow) {
  const summary: CourseLessonSummary = {
    completed: row.completedAt !== null,
    generationFailed: row.generationFailedAt !== null,
    hasContent: row.hasContent,
    id: row.id,
    kind: normalizeLessonKind(row.kind),
    position: normalizeLessonPosition(row.position),
    title: row.title,
  };

  return summary;
}

function generateId(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

const COURSE_LIST_LIMIT = 200;

const courseSelection = {
  completedLessonCount: course.completedLessonCount,
  createdAt: course.createdAt,
  description: course.description,
  id: course.id,
  lessonCount: course.lessonCount,
  status: course.status,
  title: course.title,
  updatedAt: course.updatedAt,
} as const;

const lessonSelection = {
  completedAt: courseLesson.completedAt,
  courseId: courseLesson.courseId,
  generationFailedAt: courseLesson.generationFailedAt,
  hasContent: sql<boolean>`(${courseLesson.content} is not null)`,
  id: courseLesson.id,
  kind: courseLesson.kind,
  position: courseLesson.position,
  sectionId: courseLesson.sectionId,
  title: courseLesson.title,
} as const;

const lessonContentSelection = {
  ...lessonSelection,
  content: courseLesson.content,
} as const;

export function createDrizzleCourseStore(database: Database) {
  return {
    listCourses: () =>
      withCourseError("listCourses")(
        Effect.tryPromise(() =>
          database
            .select(courseSelection)
            .from(course)
            .orderBy(desc(course.updatedAt))
            .limit(COURSE_LIST_LIMIT)
        )
      ).pipe(Effect.map((rows) => rows.map(toCourseSummary))),

    listBadges: () =>
      withCourseError("listBadges")(
        Effect.tryPromise(() =>
          database
            .select({
              courseId: courseBadge.courseId,
              earnedAt: courseBadge.earnedAt,
              id: courseBadge.id,
              label: courseBadge.label,
            })
            .from(courseBadge)
            .orderBy(desc(courseBadge.earnedAt))
            .limit(COURSE_LIST_LIMIT)
        )
      ).pipe(Effect.map((rows) => rows.map(toBadgeRecord))),

    deleteCourse: ({ courseId }) =>
      withCourseLookupError("deleteCourse", isCourseNotFound)(
        Effect.gen(function* removeCourse() {
          const deletedRows = yield* Effect.tryPromise(() =>
            database
              .delete(course)
              .where(eq(course.id, courseId))
              .returning({ id: course.id })
          );

          if (deletedRows.length === 0) {
            yield* Effect.fail(new CourseNotFound({ courseId }));
          }

          yield* Effect.void;
        })
      ),

    createCourseScaffold: ({ description, sections, title }) =>
      withCourseError("createCourseScaffold")(
        Effect.tryPromise(async () => {
          const courseId = generateId("course");
          const lessonInputs = sections.flatMap((section) => section.lessons);
          const now = new Date();

          const scaffoldLessons = await database.transaction(
            async (transactionDatabase) => {
              const createdCourseRows = await transactionDatabase
                .insert(course)
                .values({
                  completedLessonCount: 0,
                  createdAt: now,
                  description,
                  id: courseId,
                  lessonCount: lessonInputs.length,
                  title,
                  updatedAt: now,
                })
                .returning(courseSelection);

              const courseRow = createdCourseRows.at(0);

              if (courseRow === undefined) {
                throw new Error("Course scaffold insert returned no rows");
              }

              const sectionPlans = sections.flatMap((section, sectionIndex) =>
                section.lessons.length > 0
                  ? [{ section, sectionIndex }]
                  : []
              );

              const sectionIdByPosition = new Map<number, string>();

              if (sectionPlans.length > 0) {
                const insertedSectionRows = await transactionDatabase
                  .insert(courseSection)
                  .values(
                    sectionPlans.map((plan) => ({
                      courseId,
                      id: generateId("section"),
                      position: plan.sectionIndex + 1,
                      title: plan.section.title,
                    }))
                  )
                  .returning({
                    id: courseSection.id,
                    position: courseSection.position,
                  });

                for (const row of insertedSectionRows) {
                  sectionIdByPosition.set(row.position, row.id);
                }
              }

              const sectionTitleBySectionId = new Map<string, string>();

              const lessonValues = sectionPlans.flatMap((plan) => {
                const sectionId =
                  sectionIdByPosition.get(plan.sectionIndex + 1) ?? null;

                if (sectionId !== null) {
                  sectionTitleBySectionId.set(sectionId, plan.section.title);
                }

                return plan.section.lessons.map((lesson, lessonIndex) => ({
                  content: null,
                  courseId,
                  id: generateId("lesson"),
                  kind: lesson.kind,
                  position: lessonIndex + 1,
                  sectionId,
                  title: lesson.title,
                }));
              });

              if (lessonValues.length === 0) {
                return [];
              }

              const insertedLessonRows = await transactionDatabase
                .insert(courseLesson)
                .values(lessonValues)
                .returning({
                  id: courseLesson.id,
                  kind: courseLesson.kind,
                  position: courseLesson.position,
                  sectionId: courseLesson.sectionId,
                  title: courseLesson.title,
                });

              return insertedLessonRows.map((insertedLesson) => ({
                id: insertedLesson.id,
                kind: insertedLesson.kind,
                position: insertedLesson.position,
                sectionTitle:
                  sectionTitleBySectionId.get(insertedLesson.sectionId ?? "") ??
                  "",
                title: insertedLesson.title,
              }));
            }
          );

          return {
            course: {
              id: courseId,
              lessonCount: scaffoldLessons.length,
              title,
            },
            lessons: scaffoldLessons.map((scaffoldLesson) => ({
              courseId,
              id: scaffoldLesson.id,
              kind: normalizeLessonKind(scaffoldLesson.kind),
              position: scaffoldLesson.position,
              sectionTitle: scaffoldLesson.sectionTitle,
              title: scaffoldLesson.title,
            })),
          } satisfies CourseScaffoldResult;
        })
      ),

    writeCourseLessonContent: ({
      content,
      courseId,
      lessonId,
      onlyIfEmpty = false,
    }) =>
      withCourseLookupError(
        "writeCourseLessonContent",
        isCourseOrLessonNotFound
      )(
        Effect.gen(function* writeLessonContent() {
          const courseRows = yield* Effect.tryPromise(() =>
            database
              .select({ id: course.id })
              .from(course)
              .where(eq(course.id, courseId))
              .limit(1)
          );

          if (courseRows.at(0) === undefined) {
            return yield* Effect.fail(new CourseNotFound({ courseId }));
          }

          const lessonRows = yield* Effect.tryPromise(() =>
            database
              .select(lessonSelection)
              .from(courseLesson)
              .where(
                and(
                  eq(courseLesson.id, lessonId),
                  eq(courseLesson.courseId, courseId)
                )
              )
              .limit(1)
          );

          const lessonRow = lessonRows.at(0);

          if (lessonRow === undefined) {
            return yield* Effect.fail(
              new LessonNotFound({ courseId, lessonId })
            );
          }

          const now = new Date();

          const wroteContent = yield* Effect.tryPromise(async () => {
            const updatedRows = await database.transaction(
              async (transactionDatabase) => {
                const rows = await transactionDatabase
                  .update(courseLesson)
                  .set({ content, generationFailedAt: null })
                  .where(
                    onlyIfEmpty
                      ? and(
                          eq(courseLesson.id, lessonId),
                          isNull(courseLesson.content)
                        )
                      : eq(courseLesson.id, lessonId)
                  )
                  .returning({ id: courseLesson.id });

                if (rows.at(0) === undefined) {
                  return false;
                }

                await transactionDatabase
                  .update(course)
                  .set({ updatedAt: now })
                  .where(eq(course.id, courseId));

                return true;
              }
            );

            return updatedRows;
          });

          return {
            lessonId: lessonRow.id,
            position: normalizeLessonPosition(lessonRow.position),
            title: lessonRow.title,
            written: wroteContent,
          } satisfies CourseLessonWrittenResult;
        })
      ),

    getCourseStructure: ({ courseId }) =>
      withCourseLookupError("getCourseStructure", isCourseNotFound)(
        Effect.gen(function* readStructure() {
          const courseRows = yield* Effect.tryPromise(() =>
            database
              .select(courseSelection)
              .from(course)
              .where(eq(course.id, courseId))
              .limit(1)
          );

          const courseRow = courseRows.at(0);

          if (courseRow === undefined) {
            return yield* Effect.fail(new CourseNotFound({ courseId }));
          }

          const sectionRows: CourseSectionRow[] = yield* Effect.tryPromise(() =>
            database
              .select({
                id: courseSection.id,
                position: courseSection.position,
                title: courseSection.title,
              })
              .from(courseSection)
              .where(eq(courseSection.courseId, courseId))
              .orderBy(asc(courseSection.position))
          );

          const lessonRows: CourseLessonRow[] = yield* Effect.tryPromise(() =>
            database
              .select(lessonSelection)
              .from(courseLesson)
              .where(eq(courseLesson.courseId, courseId))
              .orderBy(asc(courseLesson.position))
          );

          const lessonsBySectionId = new Map<string, CourseLessonRow[]>();
          const unsectioned: CourseLessonRow[] = [];

          for (const lessonRow of lessonRows) {
            if (lessonRow.sectionId === null) {
              unsectioned.push(lessonRow);
              continue;
            }

            const sectionLessons =
              lessonsBySectionId.get(lessonRow.sectionId) ?? [];

            sectionLessons.push(lessonRow);
            lessonsBySectionId.set(lessonRow.sectionId, sectionLessons);
          }

          const sections: {
            id: string | null;
            lessons: CourseLessonSummary[];
            title: string;
          }[] = sectionRows.map((sectionRow) => ({
            id: sectionRow.id,
            lessons: (lessonsBySectionId.get(sectionRow.id) ?? []).map(
              toLessonSummary
            ),
            title: sectionRow.title,
          }));

          if (unsectioned.length > 0) {
            const firstSection = sections.at(0);

            if (firstSection === undefined) {
              sections.push({
                id: null,
                lessons: unsectioned.map(toLessonSummary),
                title: courseRow.title,
              });
            } else {
              firstSection.lessons.push(...unsectioned.map(toLessonSummary));
            }
          }

          return {
            course: toCourseSummary(courseRow),
            sections,
          } satisfies CourseDetail;
        })
      ),

    getLesson: ({ courseId, lessonId }) =>
      withCourseLookupError("getLesson", isCourseOrLessonNotFound)(
        Effect.gen(function* readLesson() {
          const courseRows = yield* Effect.tryPromise(() =>
            database
              .select({ id: course.id })
              .from(course)
              .where(eq(course.id, courseId))
              .limit(1)
          );

          if (courseRows.at(0) === undefined) {
            return yield* Effect.fail(new CourseNotFound({ courseId }));
          }

          const lessonRows: CourseLessonContentRow[] = yield* Effect.tryPromise(
            () =>
              database
                .select(lessonContentSelection)
                .from(courseLesson)
                .where(
                  and(
                    eq(courseLesson.id, lessonId),
                    eq(courseLesson.courseId, courseId)
                  )
                )
                .limit(1)
          );

          const lessonRow = lessonRows.at(0);

          if (lessonRow === undefined) {
            return yield* Effect.fail(
              new LessonNotFound({ courseId, lessonId })
            );
          }

          return {
            completed: lessonRow.completedAt !== null,
            content: lessonRow.content,
            courseId: lessonRow.courseId,
            generationFailed: lessonRow.generationFailedAt !== null,
            id: lessonRow.id,
            kind: normalizeLessonKind(lessonRow.kind),
            position: normalizeLessonPosition(lessonRow.position),
            title: lessonRow.title,
          } satisfies CourseLessonDetail;
        })
      ),

    setLessonGenerationFailed: ({ courseId, failed, lessonId }) =>
      withCourseLookupError(
        "setLessonGenerationFailed",
        isCourseOrLessonNotFound
      )(
        Effect.gen(function* recordGenerationFailure() {
          const courseRows = yield* Effect.tryPromise(() =>
            database
              .select({ id: course.id })
              .from(course)
              .where(eq(course.id, courseId))
              .limit(1)
          );

          if (courseRows.at(0) === undefined) {
            yield* Effect.fail(new CourseNotFound({ courseId }));
          }

          const updatedRows = yield* Effect.tryPromise(() =>
            database
              .update(courseLesson)
              .set({ generationFailedAt: failed ? new Date() : null })
              .where(
                and(
                  eq(courseLesson.id, lessonId),
                  eq(courseLesson.courseId, courseId)
                )
              )
              .returning({ id: courseLesson.id })
          );

          if (updatedRows.length === 0) {
            yield* Effect.fail(new LessonNotFound({ courseId, lessonId }));
          }

          yield* Effect.void;
        })
      ),

    completeLesson: ({ courseId, lessonId }) =>
      withCourseLookupError("completeLesson", isCourseOrLessonNotFound)(
        Effect.gen(function* markLessonComplete() {
          const courseRows = yield* Effect.tryPromise(() =>
            database
              .select(courseSelection)
              .from(course)
              .where(eq(course.id, courseId))
              .limit(1)
          );

          const courseRow = courseRows.at(0);

          if (courseRow === undefined) {
            return yield* Effect.fail(new CourseNotFound({ courseId }));
          }

          const lessonRows = yield* Effect.tryPromise(() =>
            database
              .select(lessonSelection)
              .from(courseLesson)
              .where(
                and(
                  eq(courseLesson.id, lessonId),
                  eq(courseLesson.courseId, courseId)
                )
              )
              .limit(1)
          );

          const lessonRow = lessonRows.at(0);

          if (lessonRow === undefined) {
            return yield* Effect.fail(
              new LessonNotFound({ courseId, lessonId })
            );
          }

          if (lessonRow.completedAt !== null) {
            return {
              course: toCourseSummary(courseRow),
              courseCompleted:
                courseRow.completedLessonCount >= courseRow.lessonCount &&
                courseRow.lessonCount > 0,
              newlyCompleted: false,
            } satisfies LessonCompletionResult;
          }

          const completion = yield* Effect.tryPromise(async () =>
            await database.transaction(async (transactionDatabase) => {
              const now = new Date();

              const newlyCompletedRows = await transactionDatabase
                .update(courseLesson)
                .set({ completedAt: now })
                .where(
                  and(
                    eq(courseLesson.id, lessonId),
                    eq(courseLesson.courseId, courseId),
                    isNull(courseLesson.completedAt)
                  )
                )
                .returning({ id: courseLesson.id });

              if (newlyCompletedRows.at(0) === undefined) {
                const currentRows = await transactionDatabase
                  .select(courseSelection)
                  .from(course)
                  .where(eq(course.id, courseId))
                  .limit(1);

                const currentRow = currentRows.at(0);

                if (currentRow === undefined) {
                  throw new CourseNotFound({ courseId });
                }

                return { courseRow: currentRow, newlyCompleted: false };
              }

              const updatedRows = await transactionDatabase
                .update(course)
                .set({
                  completedLessonCount: sql`min(${course.completedLessonCount} + 1, ${course.lessonCount})`,
                  status: sql`case when ${course.completedLessonCount} + 1 >= ${course.lessonCount} and ${course.lessonCount} > 0 then 'completed' else 'active' end`,
                })
                .where(eq(course.id, courseId))
                .returning(courseSelection);

              const updatedRow = updatedRows.at(0);

              if (updatedRow === undefined) {
                throw new CourseNotFound({ courseId });
              }

              return { courseRow: updatedRow, newlyCompleted: true };
            })
          );

          return {
            course: toCourseSummary(completion.courseRow),
            courseCompleted:
              completion.courseRow.completedLessonCount >=
                completion.courseRow.lessonCount &&
              completion.courseRow.lessonCount > 0,
            newlyCompleted: completion.newlyCompleted,
          } satisfies LessonCompletionResult;
        })
      ),

    awardBadge: ({ courseId, label }) =>
      withCourseLookupError("awardBadge", isCourseNotFound)(
        Effect.gen(function* awardCourseBadge() {
          const courseRows = yield* Effect.tryPromise(() =>
            database
              .select({ id: course.id })
              .from(course)
              .where(eq(course.id, courseId))
              .limit(1)
          );

          if (courseRows.at(0) === undefined) {
            return yield* Effect.fail(new CourseNotFound({ courseId }));
          }

          const badgeSelection = {
            courseId: courseBadge.courseId,
            earnedAt: courseBadge.earnedAt,
            id: courseBadge.id,
            label: courseBadge.label,
          } as const;

          const insertedBadgeRows = yield* Effect.tryPromise(() =>
            database
              .insert(courseBadge)
              .values({
                courseId,
                id: generateId("badge"),
                label,
              })
              .onConflictDoNothing()
              .returning(badgeSelection)
          );

          const insertedBadgeRow = insertedBadgeRows.at(0);

          if (insertedBadgeRow !== undefined) {
            return toBadgeRecord(insertedBadgeRow);
          }

          const existingBadgeRows = yield* Effect.tryPromise(() =>
            database
              .select(badgeSelection)
              .from(courseBadge)
              .where(eq(courseBadge.courseId, courseId))
              .limit(1)
          );

          const existingBadgeRow = existingBadgeRows.at(0);

          if (existingBadgeRow === undefined) {
            throw new Error("Badge insert and lookup both returned no rows");
          }

          return toBadgeRecord(existingBadgeRow);
        })
      ),

    deleteBadge: ({ badgeId }) =>
      withCourseLookupError("deleteBadge", isBadgeNotFound)(
        Effect.gen(function* removeBadge() {
          const deletedBadgeRows = yield* Effect.tryPromise(() =>
            database
              .delete(courseBadge)
              .where(eq(courseBadge.id, badgeId))
              .returning({ id: courseBadge.id })
          );

          if (deletedBadgeRows.length === 0) {
            return yield* Effect.fail(new BadgeNotFound({ badgeId }));
          }

          return yield* Effect.void;
        })
      ),
  } satisfies CourseStoreContract;
}
