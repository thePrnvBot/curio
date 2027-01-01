import { useChat } from "@ai-sdk/react";
import type { PromptInputMessage } from "@curio/ui/components/ai-elements/prompt-input";
import { useQueryClient } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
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
import { z } from "zod";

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
  getChatStoppedTurn,
  getChatStreamError,
  markChatStopped,
  subscribeToChatStop,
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
  isStreamFailure: boolean,
  isStopped: boolean
) {
  if (isStreaming) {
    return "Director is responding.";
  }

  if (isStreamFailure) {
    return "Director stopped responding because of an error.";
  }

  if (isStopped) {
    return "Director response stopped.";
  }

  if (messages.at(-1)?.role === "assistant") {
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

  const [isStoppedTurn, setIsStoppedTurn] = useState(
    () => getChatStoppedTurn(chatId) !== null
  );

  useEffect(
    () =>
      subscribeToChatStop((stoppedChatId, stopped) => {
        if (stoppedChatId === chatId) {
          setIsStoppedTurn(stopped);
        }
      }),
    [chatId]
  );

  const isStopped =
    isStoppedTurn && !isStreaming && streamErrorMessage === null;

  const streamAnnouncement = streamAnnouncementFor(
    messages,
    isStreaming,
    isStreamFailure,
    isStopped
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
        failedText.trim().length > 0
          ? "Couldn't send the message. Your text is back in the composer — try sending again."
          : "Couldn't send the message. Try sending it again.";

      const message =
        (sendError instanceof Error
          ? userFacingStreamError(sendError)
          : null) ?? fallbackCopy;

      if (shouldShowToast(message)) {
        toast.error(message);
      }
    },
    [draftKey]
  );

  const sendTextMessage = useCallback(
    async (text: string) => {
      stopSequenceRef.current += 1;
      clearChatStopped(chatId);

      try {
        await sendMessage({ text });
      } catch (sendError: unknown) {
        reportSendError(sendError, { files: [], text });
      }
    },
    [chatId, reportSendError, sendMessage]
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
      stopSequenceRef.current += 1;
      clearChatStopped(chatId);

      try {
        await (message.text.trim().length > 0
          ? sendMessage({ files: message.files, text: message.text })
          : sendMessage({ files: message.files }));
      } catch (sendError: unknown) {
        reportSendError(sendError, message);
      }
    },
    [chatId, reportSendError, sendMessage]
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
    const latestMessage = messages.at(-1);
    markChatStopped(
      chatId,
      latestMessage?.role === "assistant" ? latestMessage.id : null
    );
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

  function handleRetryStream() {
    const trailing = messages.at(-1);

    if (trailing === undefined) {
      return;
    }

    if (trailing.role === "assistant") {
      void regenerateAssistant(trailing.id);

      return;
    }

    if (trailing.role !== "user") {
      return;
    }

    const retrySequence = stopSequenceRef.current + 1;
    stopSequenceRef.current = retrySequence;
    clearChatStopped(chatId);
    playInteractionCue("tap", { emphasis: "subtle" });

    void (async () => {
      try {
        let persisted = false;

        try {
          const chatDetail = await queryClient.query(
            trpc.chats.get.queryOptions({ chatId })
          );

          if (stopSequenceRef.current !== retrySequence) {
            return;
          }

          persisted = chatDetail.messages.some(
            (message) => message.id === trailing.id
          );
        } catch (lookupError: unknown) {
          if (stopSequenceRef.current !== retrySequence) {
            return;
          }

          const lookupPayload = isTRPCClientError(lookupError)
            ? z
                .object({ data: z.object({ code: z.string() }) })
                .safeParse(lookupError)
            : null;

          if (
            lookupPayload?.success !== true ||
            lookupPayload.data.data.code !== "NOT_FOUND"
          ) {
            reportSendError(lookupError);

            return;
          }
        }

        if (persisted) {
          await regenerate({});

          return;
        }

        const files = trailing.parts.flatMap((part) =>
          part.type === "file" ? [part] : []
        );

        const textParts = trailing.parts.flatMap((part) =>
          part.type === "text" ? [part.text] : []
        );

        const text = (
          files.length > 0
            ? textParts.filter(
                (part) => part.trim().toLowerCase() !== "sent with attachments"
              )
            : textParts
        ).join("\n\n");

        if (text.trim().length === 0 && files.length === 0) {
          return;
        }

        await (text.trim().length > 0
          ? sendMessage({ files, messageId: trailing.id, text })
          : sendMessage({ files, messageId: trailing.id }));
      } catch (retryError: unknown) {
        reportSendError(retryError);
      }
    })();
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
    isStopped,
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
