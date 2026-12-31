import { Effect, Option } from "effect";
import { z } from "zod";

import type { CurioRuntime } from "../composition/runtime";
import {
  BadgeIdSchema,
  CourseIdSchema,
  LessonIdSchema,
} from "../domain/ids";
import { CourseStore } from "../services/course-store";
import { LessonCompletion } from "../services/lesson-completion";
import { LessonGenerator } from "../services/lesson-generator";
import { createMutationLimiter } from "./rate-limits";
import {
  createEffectRunner,
  enforceRateLimit,
  publicProcedure,
  respondInternalError,
  respondNotFound,
  router,
} from "./trpc";

const courseLessonLookupSchema = z.object({
  courseId: CourseIdSchema,
  lessonId: LessonIdSchema,
});

const courseIdInputSchema = z.object({
  courseId: CourseIdSchema,
});

const badgeIdInputSchema = z.object({
  badgeId: BadgeIdSchema,
});

const coursesErrorMapping = Effect.catchTags({
  BadgeNotFound: respondNotFound,
  CourseNotFound: respondNotFound,
  CourseOperationFailed: respondInternalError,
  LessonGenerationFailed: respondInternalError,
  LessonNotFound: respondNotFound,
});

const courseMutationLimiter = createMutationLimiter();
const lessonScheduleLimiter = createMutationLimiter(6);

export function createCoursesRouter(runtime: CurioRuntime) {
  const run = createEffectRunner(runtime);

  return router({
    list: publicProcedure.query(async () =>
      await run(
        Effect.gen(function* listCourses() {
          const courseStore = yield* CourseStore;

          return [...(yield* courseStore.listCourses())];
        }).pipe(coursesErrorMapping)
      )
    ),

    listBadges: publicProcedure.query(async () =>
      await run(
        Effect.gen(function* listBadges() {
          const courseStore = yield* CourseStore;

          return [...(yield* courseStore.listBadges())];
        }).pipe(coursesErrorMapping)
      )
    ),

    delete: publicProcedure
      .input(courseIdInputSchema)
      .mutation(async ({ input }) => {
        enforceRateLimit(courseMutationLimiter("local"));

        return await run(
          Effect.gen(function* deleteCourse() {
            const courseStore = yield* CourseStore;
            yield* courseStore.deleteCourse({
              courseId: input.courseId,
            });

            return { deleted: true };
          }).pipe(coursesErrorMapping)
        );
      }),

    get: publicProcedure
      .input(courseIdInputSchema)
      .query(async ({ input }) =>
        await run(
          Effect.gen(function* getCourse() {
            const courseStore = yield* CourseStore;

            return yield* courseStore.getCourseStructure({
              courseId: input.courseId,
            });
          }).pipe(coursesErrorMapping)
        )
      ),

    getLesson: publicProcedure
      .input(courseLessonLookupSchema)
      .query(async ({ input }) =>
        await run(
          Effect.gen(function* getLesson() {
            const courseStore = yield* CourseStore;

            return yield* courseStore.getLesson({
              courseId: input.courseId,
              lessonId: input.lessonId,
            });
          }).pipe(coursesErrorMapping)
        )
      ),

    scheduleNextLessonModule: publicProcedure
      .input(courseLessonLookupSchema)
      .mutation(async ({ input }) => {
        enforceRateLimit(lessonScheduleLimiter("local"));

        return await run(
          Effect.gen(function* scheduleNextLessonModule() {
            const lessonGenerator = yield* LessonGenerator;

            return yield* lessonGenerator.scheduleNextLessonModule({
              courseId: input.courseId,
              currentLessonId: input.lessonId,
            });
          }).pipe(coursesErrorMapping)
        );
      }),

    completeLesson: publicProcedure
      .input(courseLessonLookupSchema)
      .mutation(async ({ input }) => {
        enforceRateLimit(courseMutationLimiter("local"));

        return await run(
          Effect.gen(function* completeLesson() {
            const lessonCompletion = yield* LessonCompletion;

            const { awardedBadge, completion } =
              yield* lessonCompletion.completeLesson({
                courseId: input.courseId,
                lessonId: input.lessonId,
              });

            return {
              ...completion,
              badge: Option.getOrNull(awardedBadge),
            };
          }).pipe(coursesErrorMapping)
        );
      }),

    deleteBadge: publicProcedure
      .input(badgeIdInputSchema)
      .mutation(async ({ input }) => {
        enforceRateLimit(courseMutationLimiter("local"));

        return await run(
          Effect.gen(function* deleteBadge() {
            const courseStore = yield* CourseStore;
            yield* courseStore.deleteBadge({
              badgeId: input.badgeId,
            });

            return { deleted: true };
          }).pipe(coursesErrorMapping)
        );
      }),
  });
}
