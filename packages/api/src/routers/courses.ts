import { Effect, Option } from "effect";
import { z } from "zod";

import type { CurioRuntime } from "../composition/runtime";
import { createSlidingWindowLimiter } from "../infrastructure/rate-limiter";
import { CourseStore } from "../services/course-store";
import { LessonCompletion } from "../services/lesson-completion";
import { LessonGenerator } from "../services/lesson-generator";
import {
  protectedProcedure,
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
    list: protectedProcedure.query(async ({ ctx }) =>
      await runtime.runPromise(
        Effect.gen(function* listCourses() {
          const courseStore = yield* CourseStore;

          return [...(yield* courseStore.listCourses(ctx.session.user.id))];
        }).pipe(coursesErrorMapping)
      )
    ),

    listBadges: protectedProcedure.query(async ({ ctx }) =>
      await runtime.runPromise(
        Effect.gen(function* listBadges() {
          const courseStore = yield* CourseStore;

          return [...(yield* courseStore.listBadges(ctx.session.user.id))];
        }).pipe(coursesErrorMapping)
      )
    ),

    delete: protectedProcedure
      .input(courseIdInputSchema)
      .mutation(async ({ ctx, input }) => {
        enforceRateLimit(courseMutationLimiter(ctx.session.user.id));

        return await runtime.runPromise(
          Effect.gen(function* deleteCourse() {
            const courseStore = yield* CourseStore;
            yield* courseStore.deleteCourse({
              courseId: input.courseId,
              userId: ctx.session.user.id,
            });

            return { deleted: true };
          }).pipe(coursesErrorMapping)
        );
      }),

    get: protectedProcedure.input(courseIdInputSchema).query(async ({ ctx, input }) =>
      await runtime.runPromise(
        Effect.gen(function* getCourse() {
          const courseStore = yield* CourseStore;

          return yield* courseStore.getCourseStructure({
            courseId: input.courseId,
            userId: ctx.session.user.id,
          });
        }).pipe(coursesErrorMapping)
      )
    ),

    getLesson: protectedProcedure
      .input(courseLessonLookupSchema)
      .query(async ({ ctx, input }) =>
        await runtime.runPromise(
          Effect.gen(function* getLesson() {
            const courseStore = yield* CourseStore;

            return yield* courseStore.getLesson({
              courseId: input.courseId,
              lessonId: input.lessonId,
              userId: ctx.session.user.id,
            });
          }).pipe(coursesErrorMapping)
        )
      ),

    scheduleNextLessonModule: protectedProcedure
      .input(courseLessonLookupSchema)
      .mutation(async ({ ctx, input }) => {
        enforceRateLimit(lessonScheduleLimiter(ctx.session.user.id));

        return await runtime.runPromise(
          Effect.gen(function* scheduleNextLessonModule() {
            const lessonGenerator = yield* LessonGenerator;

            return yield* lessonGenerator.scheduleNextLessonModule({
              courseId: input.courseId,
              currentLessonId: input.lessonId,
              userId: ctx.session.user.id,
            });
          }).pipe(coursesErrorMapping)
        );
      }),

    completeLesson: protectedProcedure
      .input(courseLessonLookupSchema)
      .mutation(async ({ ctx, input }) => {
        enforceRateLimit(courseMutationLimiter(ctx.session.user.id));

        return await runtime.runPromise(
          Effect.gen(function* completeLesson() {
            const lessonCompletion = yield* LessonCompletion;

            const { awardedBadge, completion } =
              yield* lessonCompletion.completeLesson({
                courseId: input.courseId,
                lessonId: input.lessonId,
                userId: ctx.session.user.id,
              });

            return {
              ...completion,
              badge: Option.getOrNull(awardedBadge),
            };
          }).pipe(coursesErrorMapping)
        );
      }),

    deleteBadge: protectedProcedure
      .input(badgeIdInputSchema)
      .mutation(async ({ ctx, input }) => {
        enforceRateLimit(courseMutationLimiter(ctx.session.user.id));

        return await runtime.runPromise(
          Effect.gen(function* deleteBadge() {
            const courseStore = yield* CourseStore;
            yield* courseStore.deleteBadge({
              badgeId: input.badgeId,
              userId: ctx.session.user.id,
            });

            return { deleted: true };
          }).pipe(coursesErrorMapping)
        );
      }),
  });
}
