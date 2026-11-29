import { Effect } from "effect";
import { z } from "zod";

import type { CurioRuntime } from "../composition/runtime";
import { COURSE_LESSON_KINDS } from "../domain/course";
import {
  MAX_CUSTOM_INSTRUCTIONS_LENGTH,
  normalizeModuleKinds,
} from "../domain/learning-preferences";
import { createSlidingWindowLimiter } from "../infrastructure/rate-limiter";
import { LearningPreferencesStore } from "../services/learning-preferences-store";
import {
  protectedProcedure,
  respondInternalError,
  router,
  enforceRateLimit,
} from "./trpc";

const customInstructionsInputSchema = z.object({
  customInstructions: z
    .string()
    .max(MAX_CUSTOM_INSTRUCTIONS_LENGTH)
    .describe(
      "How the Director should adapt its teaching: pace, depth, tone, examples, and study strategies"
    ),
  moduleKinds: z
    .array(z.enum(COURSE_LESSON_KINDS))
    .min(1)
    .describe(
      "Course module kinds the Director may plan with; at least one is required"
    ),
});

const learningPreferencesErrorMapping = Effect.catchTags({
  LearningPreferencesOperationFailed: respondInternalError,
});

/** Preferences saves are rare; the window only stops runaway clients. */
const learningPreferencesMutationLimiter = createSlidingWindowLimiter({
  limit: 30,
  windowMs: 60_000,
});

export function createLearningPreferencesRouter(runtime: CurioRuntime) {
  return router({
    get: protectedProcedure.query(({ ctx }) =>
      runtime.runPromise(
        Effect.gen(function* getLearningPreferences() {
          const store = yield* LearningPreferencesStore;
          return yield* store.get(ctx.session.user.id);
        }).pipe(learningPreferencesErrorMapping)
      )
    ),

    set: protectedProcedure
      .input(customInstructionsInputSchema)
      .mutation(({ ctx, input }) => {
        enforceRateLimit(
          learningPreferencesMutationLimiter(ctx.session.user.id)
        );
        return runtime.runPromise(
          Effect.gen(function* setLearningPreferences() {
            const store = yield* LearningPreferencesStore;
            return yield* store.set({
              customInstructions: input.customInstructions.trim(),
              moduleKinds: normalizeModuleKinds(input.moduleKinds),
              userId: ctx.session.user.id,
            });
          }).pipe(learningPreferencesErrorMapping)
        );
      }),
  });
}
