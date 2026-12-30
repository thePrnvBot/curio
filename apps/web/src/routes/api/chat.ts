import { toUIMessage } from "@curio/api/domain/chat";
import { deriveFallbackChatTitle } from "@curio/api/domain/chat-title";
import type { CourseLessonKind } from "@curio/api/domain/course";
import type {
  ModelCredentialRequired,
  ModelOperationFailed,
} from "@curio/api/domain/model-settings";
import { createArtifactTool } from "@curio/api/infrastructure/artifact-create-tool";
import {
  ASK_USER_TOOL_NAME,
  createAskUserTool,
} from "@curio/api/infrastructure/ask-user-tool";
import {
  CREATE_COURSE_TOOL_NAME,
  CREATE_LESSON_TOOL_NAME,
  createCourseTool,
} from "@curio/api/infrastructure/course-create-tool";
import { createRabbitHoleTool } from "@curio/api/infrastructure/rabbit-hole/start-tool";
import {
  FIND_VIDEO_TOOL_NAME,
  VERIFY_VIDEO_TOOL_NAME,
  createVideoTools,
} from "@curio/api/infrastructure/video-tools";
import {
  WEB_READ_TOOL_NAME,
  WEB_SEARCH_TOOL_NAME,
  createWebTools,
} from "@curio/api/infrastructure/web-tools";
import { ChatRunStore } from "@curio/api/services/chat-run-store";
import { ChatStore } from "@curio/api/services/chat-store";
import { ChatTitleComposer } from "@curio/api/services/chat-title-composer";
import { createFileRoute } from "@tanstack/react-router";
import type {
  FileUIPart,
  LanguageModel,
  ModelMessage,
  ToolUIPart,
  UIMessage,
} from "ai";
import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStreamResponse,
  isStepCount,
  isToolUIPart,
  streamText,
  toUIMessageStream,
  validateUIMessages,
} from "ai";
import type { Result } from "effect";
import { Effect, Option } from "effect";
import { z } from "zod";

import {
  createScopedCourseLesson,
  createScopedCourseScaffold,
  curioRuntime,
  getScopedLearningPreferences,
  resolveScopedModel,
} from "../../services";
import { requestSession, unauthorizedResponse } from "../../utils/api-session";
import {
  isSupportedChatAttachment,
  normalizeChatAttachmentMediaType,
  validateChatAttachments,
} from "../../utils/chat-attachments";
import {
  appendAssistantFailureNote,
  CHAT_STREAM_FAILURE_TEXT,
  settleInterruptedToolParts,
} from "../../utils/chat-error-state";
import { toCourseCreatedData } from "../../utils/chat-schemas";
import {
  createDurableRun,
  commitChatRunChunks,
  markRunAborted,
  recoverStaleChatRun,
  registerRunAbortController,
  releaseRunRegistration,
} from "../../utils/durable-chat";
import { logger } from "../../utils/logger";
import { checkRateLimit } from "../../utils/rate-limit";
import { withSecurityHeaders } from "../../utils/security-headers";
import { buildChatInstructions } from "./-chat-instructions";
import { readLimitedJsonBody } from "./-json-body";

function sanitizePendingQuestionTools(conversation: readonly UIMessage[]) {
  const pendingAnswerNote =
    "The learner answered these questions; the answers are in the next user message.";

  function sanitizePart(part: UIMessage["parts"][number]) {
    if (!isToolUIPart(part)) {
      return part;
    }

    if (part.type !== `tool-${ASK_USER_TOOL_NAME}`) {
      return part;
    }

    if (
      part.state === "output-available" ||
      part.state === "output-error" ||
      part.state === "output-denied"
    ) {
      return part;
    }

    const {
      approval: _approval,
      errorText: _errorText,
      output: _output,
      ...partWithoutStateFields
    } = part;

    const settledPart: ToolUIPart = {
      ...partWithoutStateFields,
      input: "input" in part ? part.input : undefined,
      output: { note: pendingAnswerNote },
      state: "output-available",
    };

    return settledPart;
  }

  return conversation.map((message) => {
    if (message.role !== "assistant") {
      return message;
    }

    const sanitizedParts = message.parts.map(sanitizePart);

    const mutated = message.parts.some(
      (originalPart, partIndex) => sanitizedParts[partIndex] !== originalPart
    );

    return mutated ? { ...message, parts: sanitizedParts } : message;
  });
}

const MAX_STREAM_STEPS = 60;

const MAX_CHAT_REQUEST_BODY_BYTES = 56 * 1024 * 1024;

const COURSE_CHUNK_RESEARCH_TOOLS: readonly string[] = [
  WEB_SEARCH_TOOL_NAME,
  WEB_READ_TOOL_NAME,
];

const COURSE_CHUNK_VIDEO_TOOLS: readonly string[] = [
  FIND_VIDEO_TOOL_NAME,
  VERIFY_VIDEO_TOOL_NAME,
];

interface CourseChunkToolResult {
  readonly toolName: string;
  readonly output: unknown;
}

interface CourseChunkStep {
  readonly toolResults: readonly CourseChunkToolResult[];
}

interface CourseChunkStepPlan {
  readonly activeTools: string[];
  readonly toolChoice: "required";
}

function createCourseChunkStepPreparer(options: {
  readonly videoEnabled: boolean;
}) {
  const sideTools = options.videoEnabled
    ? [...COURSE_CHUNK_VIDEO_TOOLS, ...COURSE_CHUNK_RESEARCH_TOOLS]
    : [...COURSE_CHUNK_RESEARCH_TOOLS];

  return function prepareCourseChunkStep({
    stepNumber,
    steps,
  }: {
    stepNumber: number;
    steps: readonly CourseChunkStep[];
  }) {
    let plan: CourseChunkStepPlan | undefined;

    if (stepNumber !== 0) {
      let scaffoldLessonCount = 0;
      let filledLessonCount = 0;

      for (const step of steps) {
        for (const toolResult of step.toolResults) {
          if (toolResult.toolName === CREATE_COURSE_TOOL_NAME) {
            scaffoldLessonCount += Option.match(
              toCourseCreatedData(toolResult.output),
              {
                onNone: () => 0,
                onSome: (scaffold) => scaffold.lessonCount,
              }
            );
          }

          if (toolResult.toolName === CREATE_LESSON_TOOL_NAME) {
            filledLessonCount += 1;
          }
        }
      }

      if (
        scaffoldLessonCount !== 0 &&
        filledLessonCount < scaffoldLessonCount
      ) {
        plan = {
          activeTools: [CREATE_LESSON_TOOL_NAME, ...sideTools],
          toolChoice: "required",
        };
      }
    }

    return plan;
  };
}

const generateAssistantMessageId = createIdGenerator({
  prefix: "msg",
  size: 16,
});

interface ChatErrorResponseBody {
  readonly error: string;
  readonly issues?: readonly { readonly message: string }[] | undefined;
}

function secureJson(body: ChatErrorResponseBody, init?: ResponseInit) {
  return withSecurityHeaders(Response.json(body, init));
}

function chatBodyErrorResponse(reason: "invalid" | "too-large") {
  if (reason === "too-large") {
    return secureJson(
      { error: "Chat request body is too large" },
      { status: 413 }
    );
  }

  return secureJson({ error: "Invalid chat request body" }, { status: 400 });
}

const chatRequestSchema = z.object({
  id: z.string().min(1).max(64),
  message: z.unknown().optional(),
  messageId: z.string().min(1).max(64).optional(),
  trigger: z.enum(["submit-message", "regenerate-message"]).optional(),
});

function chatRateLimitResponse(headers: Record<string, string>) {
  const resetSeconds = Number(headers["RateLimit-Reset"]);

  const retryAfterSeconds = Number.isFinite(resetSeconds)
    ? Math.max(1, resetSeconds - Math.floor(Date.now() / 1000))
    : null;

  const responseHeaders = new Headers(headers);

  if (retryAfterSeconds !== null) {
    responseHeaders.set("Retry-After", String(retryAfterSeconds));
  }

  return secureJson(
    {
      error:
        retryAfterSeconds === null
          ? "Too many messages sent too quickly — give it a moment, then try again."
          : `Too many messages sent too quickly — try again in ${retryAfterSeconds} second${
              retryAfterSeconds === 1 ? "" : "s"
            }.`,
    },
    {
      headers: responseHeaders,
      status: 429,
    }
  );
}

function buildSubmitConversation(
  history: readonly UIMessage[],
  submittedMessage: UIMessage | undefined
) {
  if (submittedMessage === undefined) {
    return [...history];
  }

  return [...history, submittedMessage];
}

function conversationHistorySlice({
  history,
  regeneratedMessageId,
}: {
  history: readonly UIMessage[];
  regeneratedMessageId: string | null;
}) {
  if (regeneratedMessageId === null) {
    return [...history];
  }

  const regeneratedIndex = history.findIndex(
    (message) => message.id === regeneratedMessageId
  );

  if (regeneratedIndex === -1) {
    return [...history];
  }

  return history.slice(0, regeneratedIndex);
}

function collectText(parts: readonly UIMessage["parts"][number][]) {
  const textParts: string[] = [];

  for (const part of parts) {
    if (part.type === "text") {
      textParts.push(part.text);
    }
  }

  return textParts.join("\n");
}

async function persistGeneratedMessages({
  chatId,
  chatTitle,
  generatedMessages,
  userId,
}: {
  chatId: string;
  chatTitle: string | null;
  generatedMessages: UIMessage[];
  userId: string;
}) {
  const persistEffect = Effect.gen(function* persist() {
    const chatStore = yield* ChatStore;
    yield* chatStore.replaceMessages(
      { chatId, messages: generatedMessages },
      userId
    );

    if (chatTitle !== null) {
      yield* chatStore.setMessageTitle(chatId, userId, chatTitle);
    }
  });

  await curioRuntime.runPromise(persistEffect);
}

async function composeAndPersistChatTitle({
  chatId,
  generatedMessages,
  userId,
}: {
  chatId: string;
  generatedMessages: UIMessage[];
  userId: string;
}) {
  const firstMessageWithRole = (role: UIMessage["role"]) =>
    generatedMessages.find((message) => message.role === role);

  const firstUserMessage = firstMessageWithRole("user");
  const firstAssistantMessage = firstMessageWithRole("assistant");

  if (firstUserMessage === undefined || firstAssistantMessage === undefined) {
    return;
  }

  const userText = collectText(firstUserMessage.parts);
  const assistantText = collectText(firstAssistantMessage.parts);

  if (userText.trim() === "" || assistantText.trim() === "") {
    return;
  }

  try {
    await curioRuntime.runPromise(
      Effect.gen(function* composeAndApplyTitle() {
        const titleComposer = yield* ChatTitleComposer;

        const titleResult = yield* titleComposer.compose({
          assistantText,
          chatId,
          userText,
        });

        const chatStore = yield* ChatStore;
        yield* chatStore.setMessageTitle(chatId, userId, titleResult.title);
      }).pipe(Effect.timeout("5 seconds"))
    );
  } catch (titleError: unknown) {
    logger.warn("Failed to compose chat title", titleError);
  }
}

const failAdmittedRun = async (runId: string) => {
  try {
    await curioRuntime.runPromise(
      Effect.gen(function* failRun() {
        const chatRunStore = yield* ChatRunStore;
        yield* chatRunStore.finishRun(runId, "error");
      })
    );
  } catch (error: unknown) {
    console.warn("Failed to mark admitted chat run as failed", error);
  }
};

async function createChatResponse({
  chatId,
  chatModel,
  conversation,
  customInstructions,
  modelMessages,
  moduleKinds,
  rollbackMessages,
  runId,
  tools,
  userId,
}: {
  chatId: string;
  chatModel: LanguageModel;
  conversation: UIMessage[];
  customInstructions: string | null;
  modelMessages: ModelMessage[];
  moduleKinds: readonly CourseLessonKind[];
  rollbackMessages: UIMessage[];
  runId: string;
  tools: Parameters<typeof streamText>[0]["tools"];
  userId: string;
}) {
  const runAbortController = new AbortController();
  registerRunAbortController(runId, runAbortController);

  let persistenceFailure: Error | null = null;

  try {
    const streamConfig: Parameters<typeof streamText>[0] = {
      abortSignal: runAbortController.signal,
      instructions: buildChatInstructions({ customInstructions, moduleKinds }),
      messages: modelMessages,
      model: chatModel,
      onAbort: () => {
        markRunAborted(runId);
      },
      prepareStep: createCourseChunkStepPreparer({
        videoEnabled: moduleKinds.includes("video"),
      }),
      stopWhen: isStepCount(MAX_STREAM_STEPS),
    };

    if (tools !== undefined) {
      streamConfig.tools = tools;
    }

    const streamResult = streamText(streamConfig);

    const uiStream = toUIMessageStream({
      generateMessageId: generateAssistantMessageId,
      onError: (streamError) => {
        logger.error(
          "Chat stream failed",
          streamError instanceof Error
            ? streamError
            : "Non-Error stream failure"
        );

        return CHAT_STREAM_FAILURE_TEXT;
      },
      onEnd: async ({ isAborted, messages: generatedMessages, outcome }) => {
        if (isAborted) {
          return;
        }

        const failed = outcome.status === "failed";

        const settledMessages = settleInterruptedToolParts(
          failed
            ? appendAssistantFailureNote(generatedMessages)
            : generatedMessages,
          { preservePendingQuestions: !failed }
        );

        const isFirstExchange =
          conversation.filter((message) => message.role === "user").length ===
          1;

        try {
          await persistGeneratedMessages({
            chatId,
            chatTitle: isFirstExchange
              ? deriveFallbackChatTitle(settledMessages)
              : null,
            generatedMessages: settledMessages,
            userId,
          });

          if (isFirstExchange && !failed) {
            await composeAndPersistChatTitle({
              chatId,
              generatedMessages: settledMessages,
              userId,
            });
          }
        } catch (error: unknown) {
          persistenceFailure =
            error instanceof Error ? error : new Error(String(error));
          logger.error("Failed to persist chat messages", error);
        }
      },
      originalMessages: conversation,
      stream: streamResult.stream,
    });

    const [writerStream, responseStream] = uiStream.tee();
    curioRuntime.runFork(
      commitChatRunChunks({
        chatId,
        chunkStream: writerStream,
        hasPersistenceFailure: () => persistenceFailure !== null,
        runId,
        userId,
      }).pipe(Effect.ensuring(releaseRunRegistration(runId)))
    );

    return withSecurityHeaders(
      createUIMessageStreamResponse({
        stream: responseStream,
      })
    );
  } catch (error: unknown) {
    releaseRunRegistration(runId);
    await failAdmittedRun(runId);

    try {
      await persistGeneratedMessages({
        chatId,
        chatTitle: null,
        generatedMessages: rollbackMessages,
        userId,
      });
    } catch (rollbackError: unknown) {
      logger.error(
        "Failed to restore the chat after a stream start failure",
        rollbackError
      );
    }

    logger.error("Failed to start chat stream", error);

    return secureJson(
      {
        error:
          "The Director could not start answering — try sending the message again.",
      },
      { status: 502 }
    );
  }
}

type SubmittedMessageResolution =
  | { readonly ok: true; readonly message: UIMessage | undefined }
  | { readonly ok: false; readonly response: Response };

const resolveSubmittedMessage: (options: {
  readonly rawMessage: unknown;
  readonly trigger: "submit-message" | "regenerate-message";
}) => Promise<SubmittedMessageResolution> = async ({
  rawMessage,
  trigger,
}) => {
  if (trigger === "regenerate-message") {
    return { message: undefined, ok: true };
  }

  if (rawMessage === undefined) {
    return {
      ok: false,
      response: secureJson(
        { error: "A submitted message is required" },
        { status: 400 }
      ),
    };
  }

  try {
    const validatedMessages = await validateUIMessages({
      messages: [rawMessage],
    });

    const validatedMessage = validatedMessages.at(0);

    if (validatedMessage === undefined) {
      return {
        ok: false,
        response: secureJson(
          { error: "Invalid chat message" },
          { status: 400 }
        ),
      };
    }

    const normalizedParts = validatedMessage.parts.map((part) =>
      part.type === "file"
        ? { ...part, mediaType: normalizeChatAttachmentMediaType(part) }
        : part
    );

    const unsupportedAttachment = normalizedParts.some(
      (part) =>
        part.type === "file" && !isSupportedChatAttachment(part.mediaType)
    );

    if (unsupportedAttachment) {
      return {
        ok: false,
        response: secureJson(
          { error: "Unsupported chat attachment type" },
          { status: 400 }
        ),
      };
    }

    const attachmentValidation = validateChatAttachments(
      normalizedParts.filter((part): part is FileUIPart => part.type === "file")
    );

    if (!attachmentValidation.ok) {
      return {
        ok: false,
        response: secureJson(
          { error: attachmentValidation.error },
          { status: attachmentValidation.status }
        ),
      };
    }

    return {
      message: { ...validatedMessage, parts: normalizedParts },
      ok: true,
    };
  } catch {
    return {
      ok: false,
      response: secureJson({ error: "Invalid chat message" }, { status: 400 }),
    };
  }
};

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const sessionOption = await requestSession(request);

        if (Option.isNone(sessionOption)) {
          return withSecurityHeaders(unauthorizedResponse());
        }

        const session = sessionOption.value;

        const rateLimit = checkRateLimit(`chat:${session.user.id}`, {
          limit: 30,
          windowMs: 60_000,
        });

        if (!rateLimit.allowed) {
          return chatRateLimitResponse(rateLimit.headers);
        }

        const bodyResult = await readLimitedJsonBody(
          request,
          MAX_CHAT_REQUEST_BODY_BYTES
        );

        if (!bodyResult.ok) {
          return chatBodyErrorResponse(bodyResult.reason);
        }

        const parsedRequestBody = chatRequestSchema.safeParse(bodyResult.body);

        if (!parsedRequestBody.success) {
          logger.error("Chat request body rejected", parsedRequestBody.error);

          return secureJson(
            {
              error: "Invalid chat request body",
              issues: parsedRequestBody.error.issues,
            },
            { status: 400 }
          );
        }

        const chatId = parsedRequestBody.data.id;

        const {
          message: rawMessage,
          messageId,
          trigger,
        } = parsedRequestBody.data;

        const userId = session.user.id;
        const resolvedTrigger = trigger ?? "submit-message";

        const messageResolution = await resolveSubmittedMessage({
          rawMessage,
          trigger: resolvedTrigger,
        });

        if (!messageResolution.ok) {
          return messageResolution.response;
        }

        const { message } = messageResolution;

        const historyOutcome = await curioRuntime.runPromise(
          Effect.result(
            Effect.gen(function* history() {
              const chatStore = yield* ChatStore;
              yield* chatStore.ensureChatForUser(chatId, userId);
              yield* recoverStaleChatRun(chatId, userId);

              const messageRecords = yield* chatStore.listMessageRecords(
                chatId,
                userId
              );

              return messageRecords.map(toUIMessage);
            })
          )
        );

        if (historyOutcome._tag === "Failure") {
          if (historyOutcome.failure._tag === "ChatNotFound") {
            return secureJson({ error: "Chat not found" }, { status: 404 });
          }

          logger.error("Failed to load chat history", historyOutcome.failure);

          return secureJson(
            { error: "The Director hit a snag — your message was not sent" },
            { status: 500 }
          );
        }

        const history: UIMessage[] = historyOutcome.success;

        const conversation =
          resolvedTrigger === "regenerate-message"
            ? conversationHistorySlice({
                history,
                regeneratedMessageId: messageId ?? null,
              })
            : buildSubmitConversation(history, message);

        if (conversation.length === 0) {
          return secureJson(
            { error: "Chat request produced an empty conversation" },
            { status: 400 }
          );
        }

        const learningPreferences = await getScopedLearningPreferences(userId);

        const artifactTools = createArtifactTool();

        const courseTools = createCourseTool(
          {
            createScopedCourseLesson: async (lessonRequest) =>
              await createScopedCourseLesson(userId, lessonRequest),
            createScopedCourseScaffold: async (planRequest) =>
              await createScopedCourseScaffold(userId, planRequest),
          },
          { moduleKinds: learningPreferences.moduleKinds }
        );

        const questionTools = createAskUserTool();
        const webTools = createWebTools();

        const videoTools = learningPreferences.moduleKinds.includes("video")
          ? createVideoTools()
          : {};

        const rabbitHoleTools = createRabbitHoleTool({ chatId, userId });

        const sanitizedConversation =
          sanitizePendingQuestionTools(conversation);

        const modelMessages = await convertToModelMessages(
          sanitizedConversation
        );

        let modelResolution: Result.Result<
          LanguageModel,
          ModelCredentialRequired | ModelOperationFailed
        >;

        try {
          modelResolution = await curioRuntime.runPromise(
            Effect.result(resolveScopedModel(userId, chatId))
          );
        } catch (error: unknown) {
          logger.error("Failed to resolve the chat model", error);

          return secureJson(
            { error: "The Director hit a snag — your message was not sent" },
            { status: 500 }
          );
        }

        if (modelResolution._tag === "Failure") {
          const { failure } = modelResolution;

          if (failure._tag === "ModelCredentialRequired") {
            logger.warn(
              "Chat model is missing a user credential",
              failure.message
            );

            return secureJson({ error: failure.message }, { status: 400 });
          }

          logger.error("Failed to resolve the chat model", failure);

          return secureJson(
            { error: "The Director hit a snag — your message was not sent" },
            { status: 500 }
          );
        }

        const chatModel = modelResolution.success;

        const runAdmission = await curioRuntime.runPromise(
          Effect.result(createDurableRun(chatId, userId))
        );

        if (runAdmission._tag === "Failure") {
          if (runAdmission.failure._tag === "ChatRunInFlight") {
            return secureJson(
              {
                error:
                  "The Director is still working in this chat — switch to that tab to watch it",
              },
              { status: 409 }
            );
          }

          logger.error("Failed to admit chat run", runAdmission.failure);

          return secureJson(
            { error: "The Director hit a snag — your message was not sent" },
            { status: 500 }
          );
        }

        const runId = runAdmission.success;

        const isFirstExchange =
          sanitizedConversation.filter((candidate) => candidate.role === "user")
            .length === 1;

        try {
          await persistGeneratedMessages({
            chatId,
            chatTitle: isFirstExchange
              ? deriveFallbackChatTitle(sanitizedConversation)
              : null,
            generatedMessages: sanitizedConversation,
            userId,
          });
        } catch (persistError: unknown) {
          logger.error(
            "Failed to persist the submitted chat messages",
            persistError
          );
          await failAdmittedRun(runId);

          return secureJson(
            { error: "The Director hit a snag — your message was not sent" },
            { status: 500 }
          );
        }

        return await createChatResponse({
          chatId,
          chatModel,
          conversation: sanitizedConversation,
          customInstructions: learningPreferences.customInstructions,
          modelMessages,
          moduleKinds: learningPreferences.moduleKinds,
          rollbackMessages: [...history],
          runId,
          tools: {
            ...courseTools,
            ...questionTools,
            ...artifactTools,
            ...webTools,
            ...videoTools,
            ...rabbitHoleTools,
          },
          userId,
        });
      },
    },
  },
});
