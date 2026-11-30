import { createCurioRuntime } from "@curio/api/composition/runtime";
import type { CourseLessonKind } from "@curio/api/domain/course";
import { validateGuidedExplanation } from "@curio/api/domain/guided-explanation-validation";
import {
  DEFAULT_MODULE_KINDS,
  normalizeModuleKinds,
} from "@curio/api/domain/learning-preferences";
import { toStoredLessonContent } from "@curio/api/domain/lesson-content";
import type { ModelOperationFailed } from "@curio/api/domain/model-settings";
import { ModelCredentialRequired } from "@curio/api/domain/model-settings";
import { createApiKeyCipher } from "@curio/api/infrastructure/api-key-cipher";
import type {
  CreateLessonToolRequest,
  CreateLessonToolResult,
  CourseChunkPlanToolRequest,
  CourseScaffoldToolResult,
} from "@curio/api/infrastructure/course-create-tool";
import { createDrizzleChatRunStore } from "@curio/api/infrastructure/drizzle-chat-run-store";
import { createDrizzleChatStore } from "@curio/api/infrastructure/drizzle-chat-store";
import { createDrizzleCourseStore } from "@curio/api/infrastructure/drizzle-course-store";
import { createDrizzleLearningPreferencesStore } from "@curio/api/infrastructure/drizzle-learning-preferences-store";
import { createDrizzleModelSettingsStore } from "@curio/api/infrastructure/drizzle-model-settings-store";
import {
  OPENCODE_SESSION_HEADER_NAME,
  createOpenAiCompatibleChatModelProvider,
} from "@curio/api/infrastructure/openai-chat-model-provider";
import { createUserChatModel } from "@curio/api/infrastructure/user-chat-model";
import { ChatModelProvider } from "@curio/api/services/chat-model-provider";
import { ChatRunStore } from "@curio/api/services/chat-run-store";
import { CourseStore } from "@curio/api/services/course-store";
import { LearningPreferencesStore } from "@curio/api/services/learning-preferences-store";
import { ModelSettingsStore } from "@curio/api/services/model-settings-store";
import { createAuth } from "@curio/auth";
import { createDb } from "@curio/db";
import type { LanguageModel } from "ai";
import { Effect } from "effect";

import { ENV } from "./env.server";
import { persistCommittedPartial } from "./utils/durable-chat";
import { logger } from "./utils/logger";

export const db = createDb(ENV);
export const auth = createAuth(ENV, db);

const chatStore = createDrizzleChatStore(db);
const chatRunStore = createDrizzleChatRunStore(db);
const courseStore = createDrizzleCourseStore(db);
const apiKeyCipher = createApiKeyCipher(
  ENV.MODEL_SETTINGS_ENCRYPTION_KEY ?? ENV.BETTER_AUTH_SECRET
);

const chatModelProvider = createOpenAiCompatibleChatModelProvider({
  // "responses" for Grok/GPT Luna models, "chat-completions" for GLM/Kimi/...
  protocol: ENV.AI_PROTOCOL,
  apiKey: ENV.AI_API_KEY,
  baseUrl: ENV.AI_BASE_URL,
  // OpenCode Go routes requests per conversation via this header
  modelId: ENV.AI_MODEL,
  sessionHeaderName: OPENCODE_SESSION_HEADER_NAME,
  supportsStructuredOutputs: ENV.AI_STRUCTURED_OUTPUTS,
});

export const curioRuntime = createCurioRuntime({
  chatModelProvider,
  chatRunStore,
  chatStore,
  courseStore,
  learningPreferencesStore: createDrizzleLearningPreferencesStore(db),
  modelSettingsStore: createDrizzleModelSettingsStore(db, apiKeyCipher),
});

/**
 * Boot-time sweep for runs orphaned by a previous server restart: their
 * writer died before settling them, so a chat reopened without a live run
 * would stay submit-blocked forever otherwise (runs untouched for the same
 * staleness window the reconnect path uses are honest crash victims).
 */
const STALE_RUN_THRESHOLD_MS = 300_000;
void (async () => {
  try {
    await curioRuntime.runPromise(
      Effect.gen(function* crashOrphanedRuns() {
        const chatRunStoreService = yield* ChatRunStore;
        const crashedRuns = yield* chatRunStoreService.crashStaleRuns(
          STALE_RUN_THRESHOLD_MS
        );
        for (const crashedRun of crashedRuns) {
          yield* persistCommittedPartial(
            crashedRun.id,
            crashedRun.chatId,
            crashedRun.userId
          ).pipe(
            Effect.catch((recoveryError) =>
              Effect.logError(
                "Failed to persist a crashed run's partial message",
                crashedRun.id,
                recoveryError
              )
            )
          );
        }
        if (crashedRuns.length > 0) {
          yield* Effect.logInfo(
            `Marked ${crashedRuns.length} stale agent run(s) as crashed at boot`
          );
        }
      })
    );
  } catch (error) {
    await Effect.runPromise(
      Effect.logError("Boot-time stale run sweep failed", error)
    );
  }
})();

/**
 * Streamed chunk 1: creates the course shell (sections + empty lesson
 * placeholders) for the Director's `create_course` plan call.
 */
export async function createScopedCourseScaffold(
  userId: string,
  planRequest: CourseChunkPlanToolRequest
): Promise<CourseScaffoldToolResult> {
  const scaffold = await curioRuntime.runPromise(
    Effect.gen(function* createScopedScaffold() {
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
        userId,
      });
    })
  );
  return scaffold;
}

/**
 * Streamed chunk 2..N: fills one lesson's finished content for the
 * Director's `create_lesson` calls.
 */
export async function createScopedCourseLesson(
  userId: string,
  createLessonRequest: CreateLessonToolRequest
): Promise<CreateLessonToolResult> {
  const storedContent = toStoredLessonContent(createLessonRequest.content);
  // Advisory only: the runtime clamps and falls back, but the issues say which
  // Director field was wrong, which is what a regeneration needs to know.
  if (storedContent.kind === "guided-explanation") {
    const issues = validateGuidedExplanation(storedContent);
    if (issues.length > 0) {
      logger.warn(
        "Guided explanation content issues",
        createLessonRequest.lessonId,
        issues
      );
    }
  }
  const written = await curioRuntime.runPromise(
    Effect.gen(function* createScopedLesson() {
      const courseStoreService = yield* CourseStore;
      return yield* courseStoreService.writeCourseLessonContent({
        content: storedContent,
        courseId: createLessonRequest.courseId,
        lessonId: createLessonRequest.lessonId,
        userId,
      });
    })
  );
  return {
    done: true,
    lessonId: written.lessonId,
    position: written.position,
    title: written.title,
  };
}

/**
 * Loads the learner's Director preferences: custom instructions and the module
 * kinds a course may use. A settings read failure must never block chat, so it
 * degrades to "no custom instructions" and every module kind.
 */
export async function getScopedLearningPreferences(userId: string): Promise<{
  readonly customInstructions: string | null;
  readonly moduleKinds: readonly CourseLessonKind[];
}> {
  try {
    return await curioRuntime.runPromise(
      Effect.gen(function* resolveLearningPreferences() {
        const store = yield* LearningPreferencesStore;
        const preferences = yield* store.get(userId);
        const customInstructions = preferences?.customInstructions.trim() ?? "";
        return {
          customInstructions:
            customInstructions === "" ? null : customInstructions,
          moduleKinds: normalizeModuleKinds(preferences?.moduleKinds),
        };
      })
    );
  } catch (error: unknown) {
    logger.warn("Failed to load learning preferences", error);
    return { customInstructions: null, moduleKinds: DEFAULT_MODULE_KINDS };
  }
}

/**
 * Resolves the chat model for one conversation: the user's saved provider
 * choice (OpenAI or OpenAI-compatible, from the settings dashboard) wins;
 * without one the server default provider applies.
 *
 * The credential guard fails with `ModelCredentialRequired` (a custom
 * endpoint without a usable key must fail closed, never forwarding the
 * deployment key), and a settings read failure surfaces unchanged.
 */
export function resolveScopedModel(
  userId: string,
  chatId: string
): Effect.Effect<
  LanguageModel,
  ModelCredentialRequired | ModelOperationFailed,
  ModelSettingsStore | ChatModelProvider
> {
  return Effect.gen(function* resolveUserScopedModel() {
    const modelSettingsStore = yield* ModelSettingsStore;
    const userSettings = yield* modelSettingsStore.getUserModelSettings(userId);
    if (userSettings !== null) {
      if (userSettings.provider === "openai-compatible") {
        if (userSettings.apiKey === null || userSettings.baseUrl === null) {
          return yield* Effect.fail(
            new ModelCredentialRequired({
              baseUrl: userSettings.baseUrl ?? "",
              provider: userSettings.provider,
            })
          );
        }
        return yield* createUserChatModel(
          {
            apiKey: userSettings.apiKey,
            baseUrl: userSettings.baseUrl,
            model: userSettings.model,
            provider: userSettings.provider,
            sessionHeaderName: OPENCODE_SESSION_HEADER_NAME,
          },
          chatId
        );
      }
      return yield* createUserChatModel(
        {
          apiKey: userSettings.apiKey,
          model: userSettings.model,
          provider: userSettings.provider,
          sessionHeaderName: OPENCODE_SESSION_HEADER_NAME,
        },
        chatId,
        { serverOpenAiApiKey: ENV.AI_API_KEY }
      );
    }
    const chatModelProviderService = yield* ChatModelProvider;
    return yield* chatModelProviderService.getChatModel(chatId);
  });
}

/** Promise-facing wrapper for callers outside Effect (Rabbit Hole helpers). */
export async function createScopedModel(
  userId: string,
  chatId: string
): Promise<LanguageModel> {
  return await curioRuntime.runPromise(resolveScopedModel(userId, chatId));
}
