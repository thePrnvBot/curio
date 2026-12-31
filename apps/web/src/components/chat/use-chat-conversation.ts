import { useChat } from "@ai-sdk/react";
import type { PromptInputMessage } from "@curio/ui/components/ai-elements/prompt-input";
import { useQueryClient } from "@tanstack/react-query";
import type { UIMessage } from "ai";
import { Option } from "effect";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { toast } from "sonner";

import type { ChatComposerApi } from "@/components/chat/chat-composer";
import { extractPendingQuestions } from "@/components/chat/chat-questions-state";
import { useChatMessageWindow } from "@/components/chat/use-chat-message-window";
import { useChatRuntimeEffects } from "@/components/chat/use-chat-runtime-effects";
import {
  describeUnsupportedAttachment,
  isSupportedChatAttachment,
  withNormalizedChatAttachmentMediaTypes,
} from "@/utils/chat-attachments";
import { writeComposerDraft } from "@/utils/chat-drafts";
import {
  settleInterruptedToolParts,
  userFacingStreamError,
} from "@/utils/chat-error-state";
import {
  clearChatStopped,
  getChatInstance,
  getChatStreamError,
  markChatStopped,
  subscribeToChatStreamError,
} from "@/utils/chat-runtime";
import { appendGitHubRepoRefs } from "@/utils/github-repos";
import type { GitHubRepoRef } from "@/utils/github-repos";
import { logger } from "@/utils/logger";
import { playInteractionCue } from "@/utils/sound";
import { shouldShowToast } from "@/utils/toast-dedupe";
import { useTRPC } from "@/utils/trpc";
import { restoreUIMessages } from "@/utils/ui-messages";

function streamAnnouncementFor(
  messages: readonly UIMessage[],
  isStreaming: boolean,
  isStreamFailure: boolean
) {
  if (isStreaming) {
    return "Director is responding.";
  }

  if (isStreamFailure) {
    return "Director stopped responding because of an error.";
  }

  if (messages.some((message) => message.role === "assistant")) {
    return "Director response complete. Review the latest message.";
  }

  return "";
}

export function useChatConversation({
  chatId,
  draftKey,
  initialMessages,
  isNewChat,
}: {
  readonly chatId: string;
  readonly draftKey: string;
  readonly initialMessages: UIMessage[];
  readonly isNewChat: boolean;
}) {
  const chat = getChatInstance(chatId, initialMessages);

  const {
    messages,
    status,
    sendMessage,
    regenerate,
    stop,
    setMessages,
    error,
  } = useChat({ chat, resume: true });

  const isStreaming = status === "submitted" || status === "streaming";

  const runtimeStreamError = useSyncExternalStore(
    subscribeToChatStreamError,
    () => getChatStreamError(chatId),
    () => null
  );

  const streamErrorMessage = userFacingStreamError(error) ?? runtimeStreamError;
  const isStreamFailure = streamErrorMessage !== null;

  const treatLastAssistantAsActive =
    isStreaming || (error !== undefined && !isStreamFailure);

  const displayMessages = useMemo(
    () =>
      settleInterruptedToolParts(messages, {
        keepLastAssistantActive: treatLastAssistantAsActive,
        preservePendingQuestions: !isStreamFailure,
      }),
    [messages, treatLastAssistantAsActive, isStreamFailure]
  );

  const streamAnnouncement = streamAnnouncementFor(
    messages,
    isStreaming,
    isStreamFailure
  );

  const isStreamingRef = useRef(isStreaming);
  useEffect(() => {
    isStreamingRef.current = isStreaming;
  }, [isStreaming]);
  const stopSequenceRef = useRef(0);

  const [stagedRepos, setStagedRepos] = useState<readonly GitHubRepoRef[]>([]);

  const stageRepos = useCallback((repos: readonly GitHubRepoRef[]) => {
    setStagedRepos((previous) => {
      const staged = new Set(previous.map((repo) => repo.slug.toLowerCase()));

      const additions = repos.filter(
        (repo) => !staged.has(repo.slug.toLowerCase())
      );

      return additions.length === 0 ? previous : [...previous, ...additions];
    });
  }, []);

  const removeStagedRepo = useCallback((repo: GitHubRepoRef) => {
    setStagedRepos((previous) =>
      previous.filter(
        (candidate) => candidate.slug.toLowerCase() !== repo.slug.toLowerCase()
      )
    );
  }, []);

  const composerApiRef = useRef<ChatComposerApi | null>(null);

  const reportSendError = useCallback(
    (
      sendError: Parameters<typeof logger.error>[1],
      composed?: PromptInputMessage
    ) => {
      logger.error("Failed to send chat message", sendError);
      playInteractionCue("error", { emphasis: "subtle" });
      const failedText = composed?.text ?? "";

      if (failedText.trim().length > 0) {
        writeComposerDraft(draftKey, failedText);
        const composer = composerApiRef.current;

        if (composer !== null && composer.value === "") {
          composer.setInput(failedText);
        }
      }

      const fallbackCopy =
        "Couldn't send the message. Your text is back in the composer — try sending again.";

      const message =
        sendError instanceof Error && sendError.message.length > 0
          ? sendError.message
          : fallbackCopy;

      if (shouldShowToast(message)) {
        toast.error(message);
      }
    },
    [draftKey]
  );

  const sendTextMessage = useCallback(
    async (text: string) => {
      try {
        await sendMessage({ text });
      } catch (sendError: unknown) {
        reportSendError(sendError, { files: [], text });
      }
    },
    [reportSendError, sendMessage]
  );

  const regenerateAssistant = useCallback(
    async (messageId?: string) => {
      playInteractionCue("tap", { emphasis: "subtle" });
      stopSequenceRef.current += 1;
      clearChatStopped(chatId);

      try {
        await regenerate(messageId === undefined ? {} : { messageId });
      } catch (sendError: unknown) {
        reportSendError(sendError);
      }
    },
    [chatId, regenerate, reportSendError]
  );

  const {
    handleJumpToMessage,
    hiddenMessageCount,
    lastTextAssistantIndex,
    loadEarlierMessages,
    visibleMessages,
  } = useChatMessageWindow({
    displayMessages,
    rawMessageCount: messages.length,
  });

  const pendingQuestions = useMemo(
    () => extractPendingQuestions(displayMessages),
    [displayMessages]
  );

  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const sendQueuedMessage = useCallback(
    async (message: PromptInputMessage) => {
      try {
        await (message.text.trim().length > 0
          ? sendMessage({ files: message.files, text: message.text })
          : sendMessage({ files: message.files }));
      } catch (sendError: unknown) {
        reportSendError(sendError, message);
      }
    },
    [reportSendError, sendMessage]
  );

  const {
    enqueueMessage,
    queuedMessages,
    removeQueuedMessage,
    streamSoundStateRef,
  } = useChatRuntimeEffects({
    chatId,
    error,
    isNewChat,
    isStreaming,
    messages,
    sendQueuedMessage,
  });

  const handleRegenerateMessage = useCallback(
    (messageId: string) => {
      void regenerateAssistant(messageId);
    },
    [regenerateAssistant]
  );

  function sendPendingQuestionAnswers(answersText: string) {
    stopSequenceRef.current += 1;
    clearChatStopped(chatId);
    void sendTextMessage(answersText);
  }

  function handleMessageSubmit(message: PromptInputMessage) {
    if (Option.isSome(pendingQuestions)) {
      if (message.text.trim().length > 0) {
        sendPendingQuestionAnswers(message.text);
      }

      return;
    }

    const messageText = appendGitHubRepoRefs(message.text, stagedRepos);
    const hasText = messageText.trim().length > 0;
    const files = withNormalizedChatAttachmentMediaTypes(message.files);

    if (!hasText && files.length === 0) {
      toast.error("Write a message first");

      return;
    }

    const unsupportedFile = files.find(
      (file) => !isSupportedChatAttachment(file.mediaType)
    );

    if (unsupportedFile !== undefined) {
      toast.error(describeUnsupportedAttachment(unsupportedFile));

      return;
    }

    if (isStreaming) {
      setStagedRepos([]);
      enqueueMessage({ files, text: messageText });

      return;
    }

    stopSequenceRef.current += 1;
    clearChatStopped(chatId);
    playInteractionCue("tap");
    setStagedRepos([]);

    void (async () => {
      try {
        await (hasText
          ? sendMessage({ files, text: messageText })
          : sendMessage({ files }));
      } catch (sendError: unknown) {
        reportSendError(sendError, { files, text: messageText });
      }
    })();
  }

  function handleMessageStop() {
    playInteractionCue("close");
    streamSoundStateRef.current = "idle";
    const stopSequence = stopSequenceRef.current;
    markChatStopped(chatId);
    void stop();

    void (async () => {
      try {
        const abortResponse = await fetch(
          `/api/chat/${encodeURIComponent(chatId)}/abort`,
          { credentials: "include", method: "POST" }
        );

        if (!abortResponse.ok) {
          if (abortResponse.status !== 404) {
            logger.error(
              "Abort endpoint failed",
              abortResponse.status,
              await abortResponse.text().catch(() => "")
            );
          }

          return;
        }

        if (
          stopSequenceRef.current !== stopSequence ||
          isStreamingRef.current
        ) {
          return;
        }

        const chatDetail = await queryClient.query(
          trpc.chats.get.queryOptions({ chatId })
        );

        if (
          stopSequenceRef.current !== stopSequence ||
          isStreamingRef.current
        ) {
          return;
        }

        const restoredMessages = await restoreUIMessages(chatDetail.messages);

        if (
          stopSequenceRef.current !== stopSequence ||
          isStreamingRef.current
        ) {
          return;
        }

        setMessages(restoredMessages);
        void queryClient.invalidateQueries({
          queryKey: trpc.chats.list.queryKey(),
        });
      } catch (stopError: unknown) {
        logger.error("Failed to stop the server agent run", stopError);
      }
    })();
  }

  const trailingMessage = messages.at(-1);

  const retryAssistantMessageId =
    trailingMessage?.role === "assistant" ? trailingMessage.id : undefined;

  function handleRetryStream() {
    void regenerateAssistant(retryAssistantMessageId);
  }

  function handleSendSuggestion(suggestion: string) {
    void sendTextMessage(suggestion);
  }

  return {
    composerApiRef,
    displayMessages,
    handleJumpToMessage,
    handleLoadEarlierMessages: loadEarlierMessages,
    handleMessageSubmit,
    handleMessageStop,
    handlePendingAnswers: sendPendingQuestionAnswers,
    handleRegenerateMessage,
    handleRemoveQueuedMessage: removeQueuedMessage,
    handleRemoveStagedRepo: removeStagedRepo,
    handleRetryStream,
    handleSendSuggestion,
    handleStageRepos: stageRepos,
    hasMessages: messages.length > 0,
    hiddenMessageCount,
    isStreaming,
    lastTextAssistantIndex,
    pendingQuestions,
    queuedMessages,
    sendTextMessage,
    stagedRepos,
    status,
    streamAnnouncement,
    streamErrorMessage,
    visibleMessages,
  };
}
