import { Effect, Layer, ManagedRuntime } from "effect";

import { createCourseStoreLessonCompletion } from "../infrastructure/course-store-lesson-completion";
import { createCourseStoreLessonGenerator } from "../infrastructure/course-store-lesson-generator";
import { createGenerateTextArtifactGenerator } from "../infrastructure/generate-text-artifact-generator";
import { createGenerateTextChatTitleComposer } from "../infrastructure/generate-text-chat-title-composer";
import { createGenerateTextLessonContent } from "../infrastructure/generate-text-lesson-generator";
import { searchLessonVideosEffect } from "../infrastructure/lesson-video-search";
import { ArtifactGenerator } from "../services/artifact-generator";
import type { ChatModelProviderContract } from "../services/chat-model-provider";
import { ChatModelProvider } from "../services/chat-model-provider";
import type { ChatRunStoreContract } from "../services/chat-run-store";
import { ChatRunStore } from "../services/chat-run-store";
import type { ChatStoreContract } from "../services/chat-store";
import { ChatStore } from "../services/chat-store";
import { ChatTitleComposer } from "../services/chat-title-composer";
import type { CourseStoreContract } from "../services/course-store";
import { CourseStore } from "../services/course-store";
import { LearningPreferencesStore } from "../services/learning-preferences-store";
import type { LearningPreferencesStoreContract } from "../services/learning-preferences-store";
import { LessonCompletion } from "../services/lesson-completion";
import { LessonGenerator } from "../services/lesson-generator";
import { ModelSettingsStore } from "../services/model-settings-store";
import type { ModelSettingsStoreContract } from "../services/model-settings-store";
import { ModelUsageStore } from "../services/model-usage-store";
import type { ModelUsageStoreContract } from "../services/model-usage-store";

const LESSON_GENERATION_MODEL_SCOPE_ID = "lesson-generation";
const ARTIFACT_MODEL_SCOPE_ID = "artifact-generation";
const TITLE_MODEL_SCOPE_ID = "chat-title";

export type CurioServices =
  | ChatStore
  | ChatRunStore
  | ChatModelProvider
  | LessonGenerator
  | LessonCompletion
  | ChatTitleComposer
  | ArtifactGenerator
  | CourseStore
  | LearningPreferencesStore
  | ModelSettingsStore
  | ModelUsageStore;

export type CurioRuntime = ManagedRuntime.ManagedRuntime<CurioServices, never>;

export interface CurioApiDependencies {
  readonly chatModelProvider: ChatModelProviderContract;
  readonly chatRunStore: ChatRunStoreContract;
  readonly chatStore: ChatStoreContract;
  readonly courseStore: CourseStoreContract;
  readonly learningPreferencesStore: LearningPreferencesStoreContract;
  readonly modelSettingsStore: ModelSettingsStoreContract;
  readonly modelUsageStore: ModelUsageStoreContract;
}

function buildCurioLayer(dependencies: CurioApiDependencies) {
  const chatModelProviderLayer = Layer.succeed(
    ChatModelProvider,
    dependencies.chatModelProvider
  );

  const courseStoreLayer = Layer.succeed(CourseStore, dependencies.courseStore);

  const chatTitleComposerLayer = Layer.provide(
    Layer.effect(
      ChatTitleComposer,
      Effect.gen(function* makeTitleComposer() {
        const modelProvider = yield* ChatModelProvider;

        return createGenerateTextChatTitleComposer({
          resolveChatModel: modelProvider.getChatModel(TITLE_MODEL_SCOPE_ID),
        });
      })
    ),
    chatModelProviderLayer
  );

  const artifactGeneratorLayer = Layer.provide(
    Layer.effect(
      ArtifactGenerator,
      Effect.gen(function* makeArtifactGenerator() {
        const modelProvider = yield* ChatModelProvider;

        return createGenerateTextArtifactGenerator({
          resolveChatModel: modelProvider.getChatModel(ARTIFACT_MODEL_SCOPE_ID),
        });
      })
    ),
    chatModelProviderLayer
  );

  const lessonGeneratorLayer = Layer.provide(
    Layer.effect(
      LessonGenerator,
      Effect.gen(function* makeLessonGenerator() {
        const courseStore = yield* CourseStore;
        const modelProvider = yield* ChatModelProvider;

        return createCourseStoreLessonGenerator({
          courseStore,
          generateLessonContent: createGenerateTextLessonContent({
            findVerifiedVideo: (query) =>
              searchLessonVideosEffect(query).pipe(
                Effect.map((videos) => videos[0] ?? null)
              ),
            resolveChatModel: modelProvider.getChatModel(
              LESSON_GENERATION_MODEL_SCOPE_ID
            ),
          }),
        });
      })
    ),
    Layer.mergeAll(courseStoreLayer, chatModelProviderLayer)
  );

  const lessonCompletionLayer = Layer.provide(
    Layer.effect(
      LessonCompletion,
      Effect.gen(function* makeLessonCompletion() {
        const courseStore = yield* CourseStore;

        return createCourseStoreLessonCompletion({ courseStore });
      })
    ),
    courseStoreLayer
  );

  return Layer.mergeAll(
    Layer.succeed(ChatStore, dependencies.chatStore),
    Layer.succeed(ChatRunStore, dependencies.chatRunStore),
    chatModelProviderLayer,
    chatTitleComposerLayer,
    artifactGeneratorLayer,
    lessonGeneratorLayer,
    lessonCompletionLayer,
    courseStoreLayer,
    Layer.succeed(
      LearningPreferencesStore,
      dependencies.learningPreferencesStore
    ),
    Layer.succeed(ModelSettingsStore, dependencies.modelSettingsStore),
    Layer.succeed(ModelUsageStore, dependencies.modelUsageStore)
  );
}

export function createCurioRuntime(dependencies: CurioApiDependencies) {
  return ManagedRuntime.make(buildCurioLayer(dependencies));
}
