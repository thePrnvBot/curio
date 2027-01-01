import { isRunTailCapSignal } from "@curio/api/domain/chat-stream-signals";
import { deriveFallbackChatTitle } from "@curio/api/domain/chat-title";
import type { PromptInputMessage } from "@curio/ui/components/ai-elements/prompt-input";
import { useQueryClient } from "@tanstack/react-query";
import { isToolUIPart } from "ai";
import type { UIMessage } from "ai";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { pruneNewChatDrafts } from "@/utils/chat-drafts";
import { userFacingStreamError } from "@/utils/chat-error-state";
import {
  markChatIdle,
  markChatStreaming,
  subscribeToChatStop,
} from "@/utils/chat-runtime";
import { playInteractionCue } from "@/utils/sound";
import { shouldShowToast } from "@/utils/toast-dedupe";
import { useTRPC } from "@/utils/trpc";

function useCourseToolInvalidation(messages: readonly UIMessage[]) {
  const countedCourseToolCallsRef = useRef(new Set<string>());
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  useEffect(() => {
    const latestMessage = messages.at(-1);

    if (latestMessage === undefined) {
      return;
    }

    let newCourseChunkCount = 0;

    for (const part of latestMessage.parts) {
      if (
        isToolUIPart(part) &&
        (part.type === "tool-create_course" ||
          part.type === "tool-create_lesson") &&
        part.state === "output-available"
      ) {
        const toolCallKey = `${latestMessage.id}:${part.toolCallId}`;

        if (!countedCourseToolCallsRef.current.has(toolCallKey)) {
          countedCourseToolCallsRef.current.add(toolCallKey);
          newCourseChunkCount += 1;
        }
      }
    }

    if (newCourseChunkCount > 0) {
      void queryClient.invalidateQueries({
        queryKey: trpc.courses.pathKey(),
      });
    }
  }, [messages, queryClient, trpc]);
}

function useMessageQueue({
  isStreaming,
  sendQueuedMessage,
}: {
  readonly isStreaming: boolean;
  readonly sendQueuedMessage: (message: PromptInputMessage) => Promise<void>;
}) {
  const [queuedMessages, setQueuedMessages] = useState<
    readonly PromptInputMessage[]
  >([]);

  const queuedMessagesRef = useRef<readonly PromptInputMessage[]>([]);
  const drainingRef = useRef(false);
  const mountedRef = useRef(true);
  const sendQueuedMessageRef = useRef(sendQueuedMessage);

  useEffect(() => {
    sendQueuedMessageRef.current = sendQueuedMessage;
  }, [sendQueuedMessage]);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function drainQueue() {
    if (drainingRef.current) {
      return;
    }

    drainingRef.current = true;

    while (mountedRef.current) {
      const [nextMessage, ...remainingMessages] = queuedMessagesRef.current;

      if (nextMessage === undefined) {
        break;
      }

      queuedMessagesRef.current = remainingMessages;
      setQueuedMessages(remainingMessages);

      try {
        // oxlint-disable-next-line eslint/no-await-in-loop, react-doctor/async-await-in-loop -- queued turns must send one after another so each stream settles before the next starts
        await sendQueuedMessageRef.current(nextMessage);
      } catch (sendError: unknown) {
        console.warn("Failed to send queued message", sendError);
      }
    }

    drainingRef.current = false;
  }

  useEffect(() => {
    if (isStreaming || queuedMessages.length === 0) {
      return;
    }

    void drainQueue();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- drainQueue reads the queue and sender through refs
  }, [isStreaming, queuedMessages]);

  function enqueueMessage(message: PromptInputMessage) {
    queuedMessagesRef.current = [...queuedMessagesRef.current, message];
    setQueuedMessages(queuedMessagesRef.current);
    playInteractionCue("tap", { emphasis: "subtle" });
    toast.success("Queued — it will send when the Director finishes");
  }

  function removeQueuedMessage(messageIndex: number) {
    queuedMessagesRef.current = queuedMessagesRef.current.filter(
      (_message, index) => index !== messageIndex
    );
    setQueuedMessages(queuedMessagesRef.current);
  }

  return {
    enqueueMessage,
    queuedMessages,
    removeQueuedMessage,
  };
}

export function useChatRuntimeEffects({
  chatId,
  error,
  isNewChat,
  isStreaming,
  messages,
  sendQueuedMessage,
}: {
  readonly chatId: string;
  readonly error: Error | undefined;
  readonly isNewChat: boolean;
  readonly isStreaming: boolean;
  readonly messages: readonly UIMessage[];
  readonly sendQueuedMessage: (message: PromptInputMessage) => Promise<void>;
}) {
  useCourseToolInvalidation(messages);

  const wasStreamingRef = useRef(false);
  useEffect(() => {
    if (isStreaming) {
      if (!wasStreamingRef.current) {
        wasStreamingRef.current = true;
        markChatStreaming(chatId, deriveFallbackChatTitle(messages));
      }

      return;
    }

    if (!wasStreamingRef.current) {
      return;
    }

    wasStreamingRef.current = false;
    markChatIdle(chatId);
  }, [chatId, isStreaming, messages]);

  const { enqueueMessage, queuedMessages, removeQueuedMessage } =
    useMessageQueue({ isStreaming, sendQueuedMessage });

  const streamSoundStateRef = useRef<"idle" | "running" | "stopped">("idle");
  useEffect(
    () =>
      subscribeToChatStop((stoppedChatId, stopped) => {
        if (stoppedChatId === chatId && stopped) {
          streamSoundStateRef.current = "idle";
        }
      }),
    [chatId]
  );
  useEffect(() => {
    if (isStreaming) {
      streamSoundStateRef.current = "running";

      return;
    }

    if (streamSoundStateRef.current !== "running") {
      return;
    }

    streamSoundStateRef.current = "idle";

    if (!error) {
      playInteractionCue("ready", { emphasis: "subtle" });
    }
  }, [isStreaming, error]);

  useEffect(() => {
    if (!error) {
      return;
    }

    if (error instanceof Error && isRunTailCapSignal(error.message)) {
      return;
    }

    playInteractionCue("error");
    const message = userFacingStreamError(error);

    if (message !== null && shouldShowToast(message)) {
      toast.error(message);
    }
  }, [error]);

  useEffect(() => {
    if (isNewChat) {
      pruneNewChatDrafts(chatId);
    }
  }, [chatId, isNewChat]);

  return {
    enqueueMessage,
    queuedMessages,
    removeQueuedMessage,
    streamSoundStateRef,
  };
}
