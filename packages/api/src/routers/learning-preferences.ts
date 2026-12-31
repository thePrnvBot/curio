import { Effect } from "effect";
import { z } from "zod";

import type { CurioRuntime } from "../composition/runtime";
import { COURSE_LESSON_KINDS } from "../domain/course";
import {
  MAX_CUSTOM_INSTRUCTIONS_LENGTH,
  normalizeModuleKinds,
} from "../domain/learning-preferences";
import { LearningPreferencesStore } from "../services/learning-preferences-store";
import { createMutationLimiter } from "./rate-limits";
import {
  createEffectRunner,
  enforceRateLimit,
  publicProcedure,
  respondInternalError,
  router,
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

const learningPreferencesMutationLimiter = createMutationLimiter();

export function createLearningPreferencesRouter(runtime: CurioRuntime) {
  const run = createEffectRunner(runtime);

  return router({
    get: publicProcedure.query(async () =>
      await run(
        Effect.gen(function* getLearningPreferences() {
          const store = yield* LearningPreferencesStore;

          return yield* store.get();
        }).pipe(learningPreferencesErrorMapping)
      )
    ),

    set: publicProcedure
      .input(customInstructionsInputSchema)
      .mutation(async ({ input }) => {
        enforceRateLimit(learningPreferencesMutationLimiter("local"));

        return await run(
          Effect.gen(function* setLearningPreferences() {
            const store = yield* LearningPreferencesStore;

            return yield* store.set({
              customInstructions: input.customInstructions.trim(),
              moduleKinds: normalizeModuleKinds(input.moduleKinds),
            });
          }).pipe(learningPreferencesErrorMapping)
        );
      }),
  });
}
