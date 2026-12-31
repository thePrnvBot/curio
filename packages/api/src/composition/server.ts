import { createDb } from "@curio/db";
import { Effect } from "effect";

import { validateGuidedExplanation } from "../domain/guided-explanation-validation";
import {
  DEFAULT_MODULE_KINDS,
  normalizeModuleKinds,
} from "../domain/learning-preferences";
import { toStoredLessonContent } from "../domain/lesson-content";
import { ModelCredentialRequired } from "../domain/model-credential-required";
import { hasCompleteCompatibleCredential } from "../domain/model-credentials";
import { estimateUsageCostMicros } from "../domain/model-pricing";
import { createModelUsageDelta } from "../domain/model-usage";
import {
  DIRECTOR_PROMPT_VERSION,
  LESSON_SCHEMA_VERSION,
} from "../domain/prompt-versions";
import { createApiKeyCipher } from "../infrastructure/api-key-cipher";
import type {
  CreateLessonToolRequest,
  CreateLessonToolResult,
  CourseChunkPlanToolRequest,
} from "../infrastructure/course-create-tool";
import { createDrizzleChatRunStore } from "../infrastructure/drizzle-chat-run-store";
import { createDrizzleChatStore } from "../infrastructure/drizzle-chat-store";
import { createDrizzleCourseStore } from "../infrastructure/drizzle-course-store";
import { createDrizzleLearningPreferencesStore } from "../infrastructure/drizzle-learning-preferences-store";
import { createDrizzleModelSettingsStore } from "../infrastructure/drizzle-model-settings-store";
import { createDrizzleModelUsageStore } from "../infrastructure/drizzle-model-usage-store";
import {
  OPENCODE_SESSION_HEADER_NAME,
  createOpenAiCompatibleChatModelProvider,
} from "../infrastructure/openai-chat-model-provider";
import { withUsageTracking } from "../infrastructure/usage-tracking";
import { createUserChatModel } from "../infrastructure/user-chat-model";
import type { ChatModelProviderContract } from "../services/chat-model-provider";
import { ChatModelProvider } from "../services/chat-model-provider";
import { CourseStore } from "../services/course-store";
import { LearningPreferencesStore } from "../services/learning-preferences-store";
import { ModelSettingsStore } from "../services/model-settings-store";
import {
  recoverStaleChatRuns,
  STALE_RUN_THRESHOLD_MS,
} from "./durable-chat";
import { createCurioRuntime } from "./runtime";

export interface CurioServerEnv {
  readonly DATABASE_URL: string;
  readonly AI_BASE_URL: string;
  readonly AI_API_KEY: string;
  readonly AI_MODEL: string;
  readonly AI_PROTOCOL: "chat-completions" | "responses";
  readonly AI_STRUCTURED_OUTPUTS: boolean;
  readonly MODEL_SETTINGS_ENCRYPTION_KEY?: string | undefined;
}

const LOCAL_MODEL_SETTINGS_ENCRYPTION_KEY =
  "curio-local-model-settings-key-v1";

/**
 * The single composition root for the server: constructs the database,
 * concrete stores, model provider and Effect runtime, and exposes only the
 * application operations the web layer needs.
 */
export function createCurioServer(env: CurioServerEnv) {
  const db = createDb({ DATABASE_URL: env.DATABASE_URL });
  const chatStore = createDrizzleChatStore(db);
  const chatRunStore = createDrizzleChatRunStore(db);
  const courseStore = createDrizzleCourseStore(db);
  const modelUsageStore = createDrizzleModelUsageStore(db);

  const apiKeyCipher = createApiKeyCipher(
    env.MODEL_SETTINGS_ENCRYPTION_KEY ?? LOCAL_MODEL_SETTINGS_ENCRYPTION_KEY
  );

  const recordModelUsage = (
    scopeId: string,
    modelId: string,
    usage: { readonly inputTokens: number; readonly outputTokens: number }
  ) => {
    const delta = createModelUsageDelta({
      estimatedCostMicros: estimateUsageCostMicros(
        modelId,
        usage.inputTokens,
        usage.outputTokens
      ),
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      scopeId,
    });

    void (async () => {
      try {
        await Effect.runPromise(modelUsageStore.recordUsage(delta));
      } catch (error: unknown) {
        console.warn("Failed to record model usage", error);
      }
    })();
  };

  const baseChatModelProvider = createOpenAiCompatibleChatModelProvider({
    protocol: env.AI_PROTOCOL,
    apiKey: env.AI_API_KEY,
    baseUrl: env.AI_BASE_URL,
    modelId: env.AI_MODEL,
    sessionHeaderName: OPENCODE_SESSION_HEADER_NAME,
    supportsStructuredOutputs: env.AI_STRUCTURED_OUTPUTS,
  });

  const chatModelProvider: ChatModelProviderContract = {
    getChatModel: (scopeId) =>
      baseChatModelProvider.getChatModel(scopeId).pipe(
        Effect.map((model) =>
          withUsageTracking(model, (usage) => {
            recordModelUsage(scopeId, env.AI_MODEL, usage);
          })
        )
      ),
  };

  const curioRuntime = createCurioRuntime({
    chatModelProvider,
    chatRunStore,
    chatStore,
    courseStore,
    learningPreferencesStore: createDrizzleLearningPreferencesStore(db),
    modelSettingsStore: createDrizzleModelSettingsStore(db, apiKeyCipher),
    modelUsageStore,
  });

  async function createCourseScaffold(planRequest: CourseChunkPlanToolRequest) {
    return await curioRuntime.runPromise(
      Effect.gen(function* createScaffold() {
        const courseStoreService = yield* CourseStore;

        return yield* courseStoreService.createCourseScaffold({
          description: planRequest.description ?? "",
          sections: planRequest.sections.map((section) => ({
            lessons: section.lessons.map((lesson) => ({
              kind: lesson.kind,
              title: lesson.title,
            })),
            title: section.title,
          })),
          title: planRequest.title,
        });
      })
    );
  }

  async function createCourseLesson(createLessonRequest: CreateLessonToolRequest) {
    const storedContent = toStoredLessonContent(createLessonRequest.content, {
      promptVersion: DIRECTOR_PROMPT_VERSION,
      schemaVersion: LESSON_SCHEMA_VERSION,
    });

    if (storedContent.kind === "guided-explanation") {
      const issues = validateGuidedExplanation(storedContent);

      if (issues.length > 0) {
        console.warn(
          "Guided explanation content issues",
          createLessonRequest.lessonId,
          issues
        );
      }
    }

    const written = await curioRuntime.runPromise(
      Effect.gen(function* createLesson() {
        const courseStoreService = yield* CourseStore;

        return yield* courseStoreService.writeCourseLessonContent({
          content: storedContent,
          courseId: createLessonRequest.courseId,
          lessonId: createLessonRequest.lessonId,
        });
      })
    );

    const result: CreateLessonToolResult = {
      done: true,
      lessonId: written.lessonId,
      position: written.position,
      title: written.title,
    };

    return result;
  }

  async function getLearningPreferences() {
    try {
      return await curioRuntime.runPromise(
        Effect.gen(function* resolveLearningPreferences() {
          const store = yield* LearningPreferencesStore;
          const preferences = yield* store.get();
          const customInstructions = preferences?.customInstructions.trim() ?? "";

          return {
            customInstructions:
              customInstructions === "" ? null : customInstructions,
            moduleKinds: normalizeModuleKinds(preferences?.moduleKinds),
          };
        })
      );
    } catch (error: unknown) {
      console.warn("Failed to load learning preferences", error);

      return { customInstructions: null, moduleKinds: DEFAULT_MODULE_KINDS };
    }
  }

  function resolveChatModel(chatId: string) {
    return Effect.gen(function* resolveConfiguredModel() {
      const modelSettingsStore = yield* ModelSettingsStore;
      const modelSettings = yield* modelSettingsStore.getModelSettings();

      if (modelSettings !== null) {
        if (modelSettings.provider === "openai-compatible") {
          if (
            !hasCompleteCompatibleCredential(modelSettings) ||
            modelSettings.apiKey === null ||
            modelSettings.baseUrl === null
          ) {
            return yield* Effect.fail(
              new ModelCredentialRequired({
                baseUrl: modelSettings.baseUrl ?? "",
                provider: modelSettings.provider,
              })
            );
          }

          const model = yield* createUserChatModel(
            {
              apiKey: modelSettings.apiKey,
              baseUrl: modelSettings.baseUrl,
              model: modelSettings.model,
              provider: modelSettings.provider,
              sessionHeaderName: OPENCODE_SESSION_HEADER_NAME,
            },
            chatId
          );

          return withUsageTracking(model, (usage) => {
            recordModelUsage(chatId, modelSettings.model, usage);
          });
        }

        const model = yield* createUserChatModel(
          {
            apiKey: modelSettings.apiKey,
            model: modelSettings.model,
            provider: modelSettings.provider,
            sessionHeaderName: OPENCODE_SESSION_HEADER_NAME,
          },
          chatId,
          { serverOpenAiApiKey: env.AI_API_KEY }
        );

        return withUsageTracking(model, (usage) => {
          recordModelUsage(chatId, modelSettings.model, usage);
        });
      }

      const chatModelProviderService = yield* ChatModelProvider;

      return yield* chatModelProviderService.getChatModel(chatId);
    });
  }

  async function createChatModel(chatId: string) {
    return await curioRuntime.runPromise(resolveChatModel(chatId));
  }

  async function recoverStaleRunsOnBoot() {
    try {
      await curioRuntime.runPromise(
        Effect.gen(function* crashOrphanedRuns() {
          const recoveredRuns = yield* recoverStaleChatRuns(
            STALE_RUN_THRESHOLD_MS
          );

          if (recoveredRuns > 0) {
            yield* Effect.logInfo(
              `Recovered ${recoveredRuns} stale agent run(s) at boot`
            );
          }
        })
      );
    } catch (error: unknown) {
      console.error("Boot-time stale run sweep failed", error);
    }
  }

  return {
    createChatModel,
    createCourseLesson,
    createCourseScaffold,
    curioRuntime,
    getLearningPreferences,
    recoverStaleRunsOnBoot,
    resolveChatModel,
  };
}

export type CurioServer = ReturnType<typeof createCurioServer>;
