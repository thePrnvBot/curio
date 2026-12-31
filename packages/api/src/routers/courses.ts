import { Effect, Option } from "effect";
import { z } from "zod";

import type { CurioRuntime } from "../composition/runtime";
import { createSlidingWindowLimiter } from "../infrastructure/rate-limiter";
import { CourseStore } from "../services/course-store";
import { LessonCompletion } from "../services/lesson-completion";
import { LessonGenerator } from "../services/lesson-generator";
import {
  publicProcedure,
  respondInternalError,
  respondNotFound,
  router,
  enforceRateLimit,
} from "./trpc";

const courseLessonLookupSchema = z.object({
  courseId: z.string().min(1).max(64),
  lessonId: z.string().min(1).max(64),
});

const courseIdInputSchema = z.object({
  courseId: z.string().min(1).max(64),
});

const badgeIdInputSchema = z.object({
  badgeId: z.string().min(1).max(64),
});

const coursesErrorMapping = Effect.catchTags({
  BadgeNotFound: respondNotFound,
  CourseNotFound: respondNotFound,
  CourseOperationFailed: respondInternalError,
  LessonGenerationFailed: respondInternalError,
  LessonNotFound: respondNotFound,
});

const courseMutationLimiter = createSlidingWindowLimiter({
  limit: 30,
  windowMs: 60_000,
});

const lessonScheduleLimiter = createSlidingWindowLimiter({
  limit: 6,
  windowMs: 60_000,
});

export function createCoursesRouter(runtime: CurioRuntime) {
  return router({
    list: publicProcedure.query(async () =>
      await runtime.runPromise(
        Effect.gen(function* listCourses() {
          const courseStore = yield* CourseStore;

          return [...(yield* courseStore.listCourses())];
        }).pipe(coursesErrorMapping)
      )
    ),

    listBadges: publicProcedure.query(async () =>
      await runtime.runPromise(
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

        return await runtime.runPromise(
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
        await runtime.runPromise(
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
        await runtime.runPromise(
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

        return await runtime.runPromise(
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

        return await runtime.runPromise(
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

        return await runtime.runPromise(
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
