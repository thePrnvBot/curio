import type { Effect } from "effect";
import { Context } from "effect";

import type { CourseLessonKind } from "../domain/course";
import type { LearningPreferencesOperationFailed } from "../domain/learning-preferences";

export interface LearningPreferencesRecord {
  readonly customInstructions: string;
  /** Module kinds the Director may use when planning a course. */
  readonly moduleKinds: readonly CourseLessonKind[];
}

export interface LearningPreferencesInput {
  readonly userId: string;
  readonly customInstructions: string;
  readonly moduleKinds: readonly CourseLessonKind[];
}

export interface LearningPreferencesStoreContract {
  /** Null when the user has not saved any preferences yet. */
  readonly get: (
    userId: string
  ) => Effect.Effect<
    LearningPreferencesRecord | null,
    LearningPreferencesOperationFailed
  >;
  readonly set: (
    input: LearningPreferencesInput
  ) => Effect.Effect<
    LearningPreferencesRecord,
    LearningPreferencesOperationFailed
  >;
}

export class LearningPreferencesStore extends Context.Service<
  LearningPreferencesStore,
  LearningPreferencesStoreContract
>()("curio/LearningPreferencesStore") {}
