import { useChat } from "@ai-sdk/react";
import { deriveFallbackChatTitle } from "@curio/api/domain/chat-title";
import {
  CREATE_COURSE_TOOL_NAME,
  CREATE_LESSON_TOOL_NAME,
} from "@curio/api/infrastructure/course-create-tool";
import type { ChatAttachmentData } from "@curio/ui/components/ai-elements/attachments";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@curio/ui/components/ai-elements/conversation";
import {
  Message,
  MessageAction,
  MessageActions,
  MessageContent,
  MessageResponse,
} from "@curio/ui/components/ai-elements/message";
import type { MessageResponseProps } from "@curio/ui/components/ai-elements/message";
import {
  PromptInput,
  PromptInputActionAddAttachmentsButton,
  PromptInputBody,
  PromptInputButton,
  PromptInputFooter,
  PromptInputProvider,
  PromptInputSubmit,
  PromptInputTools,
  usePromptInputController,
} from "@curio/ui/components/ai-elements/prompt-input";
import type { PromptInputMessage } from "@curio/ui/components/ai-elements/prompt-input";
import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from "@curio/ui/components/ai-elements/reasoning";
import {
  Tool,
  ToolContent,
  ToolErrorDisplay,
  ToolHeader,
} from "@curio/ui/components/ai-elements/tool";
import { Button } from "@curio/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { isToolUIPart } from "ai";
import type { ToolUIPart, UIMessage } from "ai";
import { Option } from "effect";
import {
  ArrowUpRightIcon,
  ClockIcon,
  CopyIcon,
  PanelRightIcon,
  RefreshCwIcon,
  SparklesIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  ReactNode,
  RefObject,
} from "react";
import { toast } from "sonner";

import ChatSessionPanel from "@/components/chat-session-panel";
import {
  getChatSidebarGutters,
  useChatSidebarLayout,
} from "@/components/chat-sidebar-layout";
import { findScrollableAncestor, scrollToSessionMessage } from "@/utils/chat-scroll";
import { ArtifactInlineView } from "@/components/chat/chat-artifact-card";
import { ArtifactToolView } from "@/components/chat/chat-artifact-tool-card";
import { ChatDraftSync, ChatComposerSeed } from "@/components/chat/chat-draft";
import { InlineFilePartView } from "@/components/chat/chat-file-media";
import { PromptInputAttachmentsDisplay } from "@/components/chat/chat-input-attachments";
import {
  PromptInputReposDisplay,
  PromptInputTextareaWithGitHubRepos,
} from "@/components/chat/chat-input-repos";
import {
  ChatSkeleton,
  CourseCreatedNote,
  LessonChunkNote,
} from "@/components/chat/chat-notes";
import { PendingQuestionsPanel } from "@/components/chat/chat-questions";
import { extractPendingQuestions } from "@/components/chat/chat-questions-state";
import { WebToolView } from "@/components/chat/chat-web-tools";
import { GitHubRepoLink } from "@/components/chat/github-repo-chip";
import { RabbitHoleHost } from "@/components/rabbit-hole/rabbit-hole-host";
import { RabbitHolePromptNote } from "@/components/rabbit-hole/rabbit-hole-prompt-note";
import { RabbitHoleToolCard } from "@/components/rabbit-hole/rabbit-hole-tool-card";
import {
  CHAT_ATTACHMENT_ACCEPT,
  describeUnsupportedAttachment,
  isSupportedChatAttachment,
  MAX_CHAT_ATTACHMENT_BYTES,
  withNormalizedChatAttachmentMediaTypes,
} from "@/utils/chat-attachments";
import {
  newChatDraftKey,
  pruneNewChatDrafts,
  writeComposerDraft,
} from "@/utils/chat-drafts";
import {
  settleInterruptedToolParts,
  toolFailureMessage,
  userFacingStreamError,
} from "@/utils/chat-error-state";
import {
  clearChatStopped,
  getChatInstance,
  getChatStreamError,
  markChatIdle,
  markChatStopped,
  markChatStreaming,
  subscribeToChatStreamError,
} from "@/utils/chat-runtime";
import {
  toArtifactData,
  toCourseCreatedData,
  toLessonChunkData,
} from "@/utils/chat-schemas";
import { isRunTailCapSignal } from "@/utils/chat-stream-signals";
import { appendGitHubRepoRefs } from "@/utils/github-repos";
import type { GitHubRepoRef } from "@/utils/github-repos";
import { logger } from "@/utils/logger";
import { parseRabbitHoleUserPrompt } from "@/utils/rabbit-hole-prompt";
import { playInteractionCue } from "@/utils/sound";
import { shouldShowToast } from "@/utils/toast-dedupe";
import { useTRPC } from "@/utils/trpc";
import type { ArtifactUIData } from "@/utils/ui-messages";
import { restoreUIMessages } from "@/utils/ui-messages";

export { ChatSkeleton } from "@/components/chat/chat-notes";

export interface PersistedChatMessageRecord {
  readonly id: string;
  readonly role: string;
  readonly parts: unknown;
}

const TOOL_WEB_SEARCH = "tool-web_search";
const TOOL_WEB_READ = "tool-web_read";
const TOOL_RABBIT_HOLE = "tool-start_rabbit_hole";
const TOOL_CREATE_ARTIFACT = "tool-create_artifact";

const GROUPABLE_TOOL_TYPES: ReadonlySet<string> = new Set([
  TOOL_WEB_SEARCH,
  TOOL_WEB_READ,
  TOOL_RABBIT_HOLE,
  TOOL_CREATE_ARTIFACT,
]);

const USER_MESSAGE_COMPONENTS: NonNullable<
  MessageResponseProps["components"]
> = {
  a: GitHubRepoLink,
};

const STARTER_SUGGESTIONS_POOL = [
  "Explain photosynthesis with a simple visual",
  "Teach me SQL joins with a tiny example",
  "Quiz me on the causes of the French Revolution",
  "Build an interactive wave-interference lab",
  "Show compound interest with a visual I can adjust",
  "Teach me regular expressions with short puzzles",
  "Compare Stoic ideas with a real-life decision",
  "Explain black holes step by step",
  "Teach me music theory by ear",
  "Explain neural networks without heavy jargon",
  "Make an interactive model of supply and demand",
  "Help me understand how vaccines train the immune system",
] as const;

const STARTER_SUGGESTION_COUNT = 4;

function starterSuggestionsForRotation(
  rotation: number,
  count: number = STARTER_SUGGESTION_COUNT
) {
  const poolLength = STARTER_SUGGESTIONS_POOL.length;
  const offset = ((rotation % poolLength) + poolLength) % poolLength;
  const suggestions: string[] = [];

  for (let index = 0; index < Math.min(count, poolLength); index += 1) {
    const suggestion = STARTER_SUGGESTIONS_POOL[(offset + index) % poolLength];

    if (suggestion !== undefined) {
      suggestions.push(suggestion);
    }
  }

  return suggestions;
}

function starterSuggestionsForChat(chatId: string) {
  let hash = 0;

  for (let index = 0; index < chatId.length; index += 1) {
    const codePoint = chatId.codePointAt(index) ?? 0;
    hash = (hash * 31 + codePoint) % 2_147_483_647;
  }

  return starterSuggestionsForRotation(hash % STARTER_SUGGESTIONS_POOL.length);
}

type RestoredMessagesState =
  | { readonly status: "restoring" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly messages: UIMessage[] };

const MESSAGE_WINDOW_STEP = 50;

function useRestoredMessages(
  persistedMessages: readonly PersistedChatMessageRecord[] | undefined
) {
  const initialPersistedMessagesRef = useRef(persistedMessages);

  const [state, setState] = useState<RestoredMessagesState>(() =>
    persistedMessages !== undefined && persistedMessages.length > 0
      ? { status: "restoring" }
      : { status: "ready", messages: [] }
  );

  const [restoreRequest, setRestoreRequest] = useState({
    messages: persistedMessages,
  });

  useEffect(() => {
    const initialMessages = restoreRequest.messages;
    let cancelled = false;

    async function restorePersistedMessages() {
      if (initialMessages === undefined || initialMessages.length === 0) {
        return;
      }

      try {
        const messages = await restoreUIMessages(initialMessages);

        if (!cancelled) {
          setState({ status: "ready", messages });
        }
      } catch (error: unknown) {
        logger.error("Failed to restore chat messages", error);

        if (!cancelled) {
          setState({ status: "error" });
        }
      }
    }

    void restorePersistedMessages();

    return () => {
      cancelled = true;
    };
  }, [restoreRequest]);

  return {
    retry: () => {
      setState({ status: "restoring" });
      setRestoreRequest({ messages: initialPersistedMessagesRef.current });
    },
    state,
  };
}

type MessagePart = UIMessage["parts"][number];

function renderInlinePart(
  part: MessagePart,
  partIndex: number,
  isStreaming: boolean
) {
  if (part.type === "text") {
    return part.text.length > 0 ? (
      <MessageResponse key={partIndex}>{part.text}</MessageResponse>
    ) : null;
  }

  if (part.type === "reasoning") {
    if (part.text.trim().length === 0) {
      return null;
    }

    return (
      <Reasoning
        defaultOpen={false}
        isStreaming={part.state === "streaming" && isStreaming}
        key={partIndex}
      >
        <ReasoningTrigger />
        <ReasoningContent>{part.text}</ReasoningContent>
      </Reasoning>
    );
  }

  return null;
}

function isStructuralPart(part: MessagePart) {
  return (
    part.type === "data-artifact" || part.type === "file" || isToolUIPart(part)
  );
}

function CourseToolFailureCard({
  part,
  title,
}: {
  part: ToolUIPart;
  title: string;
}) {
  return (
    <Tool defaultOpen={false} key={part.toolCallId}>
      <ToolHeader state={part.state} title={title} type={part.type} />
      <ToolContent>
        <ToolErrorDisplay>
          {toolFailureMessage(part, {
            denied: `${title} was not approved.`,
            error: `${title} failed before the course could be updated.`,
          })}
        </ToolErrorDisplay>
      </ToolContent>
    </Tool>
  );
}

function renderCreateCoursePart(part: ToolUIPart, structuralKey: string) {
  if (part.state === "output-error" || part.state === "output-denied") {
    return (
      <div className="w-full" key={structuralKey}>
        <CourseToolFailureCard part={part} title="Create course" />
      </div>
    );
  }

  if (part.state !== "output-available") {
    return null;
  }

  const createdCourseData = toCourseCreatedData(part.output);

  if (Option.isNone(createdCourseData)) {
    return null;
  }

  return (
    <div className="w-full" key={structuralKey}>
      <CourseCreatedNote courseData={createdCourseData.value} />
    </div>
  );
}

function renderCreateLessonPart(part: ToolUIPart, structuralKey: string) {
  if (part.state === "output-error" || part.state === "output-denied") {
    return (
      <div className="w-full" key={structuralKey}>
        <CourseToolFailureCard part={part} title="Fill lesson" />
      </div>
    );
  }

  if (part.state !== "output-available") {
    return null;
  }

  const lessonChunkData = toLessonChunkData(part.output);

  if (Option.isNone(lessonChunkData)) {
    return null;
  }

  return (
    <div className="w-full" key={structuralKey}>
      <LessonChunkNote
        position={lessonChunkData.value.position}
        title={lessonChunkData.value.title}
      />
    </div>
  );
}

function renderStructuralPart(part: MessagePart, partIndex: number) {
  const structuralKey = `artifact-structural-${partIndex}`;

  if (part.type === "data-artifact") {
    const inlineArtifactData = toArtifactData(part.data);

    if (Option.isNone(inlineArtifactData)) {
      return null;
    }

    return (
      <ArtifactInlineView data={inlineArtifactData.value} key={structuralKey} />
    );
  }

  if (part.type === "file") {
    const fileEntry: ChatAttachmentData = {
      filename: part.filename,
      id: `file-${partIndex}`,
      mediaType: part.mediaType,
      url: part.url,
    };

    return <InlineFilePartView fileEntry={fileEntry} key={structuralKey} />;
  }

  if (!isToolUIPart(part)) {
    return null;
  }

  if (part.type === `tool-${CREATE_COURSE_TOOL_NAME}`) {
    return renderCreateCoursePart(part, structuralKey);
  }

  if (part.type === `tool-${CREATE_LESSON_TOOL_NAME}`) {
    return renderCreateLessonPart(part, structuralKey);
  }

  if (part.type === TOOL_WEB_SEARCH || part.type === TOOL_WEB_READ) {
    return <WebToolView key={structuralKey} parts={[part]} />;
  }

  if (part.type === TOOL_RABBIT_HOLE) {
    return <RabbitHoleToolCard key={structuralKey} parts={[part]} />;
  }

  if (part.type !== TOOL_CREATE_ARTIFACT) {
    return null;
  }

  const publishedArtifactData =
    part.state === "output-available"
      ? toArtifactData(part.input)
      : Option.none<ArtifactUIData>();

  return (
    <div className="w-full space-y-2" key={structuralKey}>
      <ArtifactToolView
        hideArtifact={Option.isSome(publishedArtifactData)}
        parts={[part]}
      />
      {Option.isSome(publishedArtifactData) && (
        <ArtifactInlineView data={publishedArtifactData.value} />
      )}
    </div>
  );
}

function isGroupableToolPart(part: MessagePart): part is ToolUIPart {
  return isToolUIPart(part) && GROUPABLE_TOOL_TYPES.has(part.type);
}

function renderGroupedToolParts(
  parts: readonly ToolUIPart[],
  structuralKey: string
) {
  const [firstPart] = parts;

  if (firstPart === undefined) {
    return null;
  }

  if (firstPart.type === TOOL_WEB_SEARCH || firstPart.type === TOOL_WEB_READ) {
    return <WebToolView key={structuralKey} parts={parts} />;
  }

  if (firstPart.type === TOOL_RABBIT_HOLE) {
    return <RabbitHoleToolCard key={structuralKey} parts={parts} />;
  }

  if (firstPart.type !== TOOL_CREATE_ARTIFACT) {
    return null;
  }

  const publishedArtifacts = parts.flatMap((part) => {
    if (part.state !== "output-available") {
      return [];
    }

    const artifactData = toArtifactData(part.input);

    return Option.isSome(artifactData) ? [artifactData.value] : [];
  });

  return (
    <div className="w-full space-y-2" key={structuralKey}>
      <ArtifactToolView
        hideArtifact={publishedArtifacts.length > 0}
        parts={parts}
      />
      {publishedArtifacts.map((artifactData, artifactIndex) => (
        <ArtifactInlineView
          data={artifactData}
          key={`${firstPart.toolCallId}-artifact-${artifactIndex}`}
        />
      ))}
    </div>
  );
}

function renderUserMessageParts(message: UIMessage) {
  const rendered: ReactNode[] = [];
  const hasFileParts = message.parts.some((part) => part.type === "file");

  for (const [partIndex, part] of message.parts.entries()) {
    if (part.type === "text" && part.text.length > 0) {
      if (
        hasFileParts &&
        part.text.trim().toLowerCase() === "sent with attachments"
      ) {
        continue;
      }

      const rabbitHolePrompt = parseRabbitHoleUserPrompt(part.text);

      if (rabbitHolePrompt !== null) {
        rendered.push(
          <div className="ml-auto w-full" key={`user-rabbit-${partIndex}`}>
            <RabbitHolePromptNote prompt={rabbitHolePrompt} />
          </div>
        );
        continue;
      }

      rendered.push(
        <MessageContent key={`user-text-${partIndex}`}>
          <MessageResponse components={USER_MESSAGE_COMPONENTS}>
            {part.text}
          </MessageResponse>
        </MessageContent>
      );
      continue;
    }

    if (part.type === "file") {
      const fileEntry: ChatAttachmentData = {
        filename: part.filename,
        id: `user-file-${partIndex}`,
        mediaType: part.mediaType,
        url: part.url,
      };

      rendered.push(
        <div
          className="ml-auto w-fit max-w-full"
          key={`user-file-${partIndex}`}
        >
          <InlineFilePartView fileEntry={fileEntry} />
        </div>
      );
    }
  }

  return rendered;
}

function renderMessageParts(message: UIMessage, isStreaming: boolean) {
  if (message.role === "user") {
    return renderUserMessageParts(message);
  }

  const rendered: ReactNode[] = [];
  let inlineNodes: ReactNode[] = [];
  let inlineStart: number | null = null;

  const flushInlineNodes = () => {
    if (inlineNodes.length === 0) {
      return;
    }

    rendered.push(
      <MessageContent key={`inline-${inlineStart ?? 0}`}>
        {inlineNodes}
      </MessageContent>
    );
    inlineNodes = [];
    inlineStart = null;
  };

  const groupedToolParts = new Map<string, ToolUIPart[]>();

  for (const part of message.parts) {
    if (!isGroupableToolPart(part)) {
      continue;
    }

    const existing = groupedToolParts.get(part.type);

    if (existing === undefined) {
      groupedToolParts.set(part.type, [part]);
    } else {
      existing.push(part);
    }
  }

  for (const [partIndex, part] of message.parts.entries()) {
    if (isStructuralPart(part)) {
      let structuralNode: ReactNode = null;

      if (isGroupableToolPart(part)) {
        const group = groupedToolParts.get(part.type) ?? [part];

        if (group[0] !== part) {
          continue;
        }

        flushInlineNodes();
        structuralNode =
          group.length > 1
            ? renderGroupedToolParts(group, `artifact-structural-${partIndex}`)
            : renderStructuralPart(part, partIndex);
      } else {
        flushInlineNodes();
        structuralNode = renderStructuralPart(part, partIndex);
      }

      if (structuralNode !== null && structuralNode !== undefined) {
        rendered.push(structuralNode);
      }

      continue;
    }

    inlineStart ??= partIndex;

    const inlineNode = renderInlinePart(part, partIndex, isStreaming);

    if (inlineNode !== null && inlineNode !== undefined) {
      inlineNodes.push(inlineNode);
    }
  }

  flushInlineNodes();

  return rendered;
}

const ChatMessageRow = memo(
  ({
    isLastTextAssistant,
    isStreaming,
    message,
    onRegenerate,
  }: {
    isLastTextAssistant: boolean;
    isStreaming: boolean;
    message: UIMessage;
    onRegenerate: (messageId: string) => void;
  }) => {
    const isAssistant = message.role === "assistant";

    const messageText = message.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n\n");

    return (
      <Message data-message-id={message.id} from={message.role} tabIndex={-1}>
        {renderMessageParts(message, isStreaming)}

        {isAssistant && isLastTextAssistant && !isStreaming && (
          <MessageActions>
            <MessageAction
              label="Copy response"
              onClick={() => {
                void (async () => {
                  try {
                    await navigator.clipboard.writeText(messageText);
                    playInteractionCue("tap", { emphasis: "subtle" });
                    toast.success("Copied to clipboard");
                  } catch {
                    toast.error("Copy failed");
                  }
                })();
              }}
              tooltip="Copy response"
            >
              <CopyIcon />
            </MessageAction>
            <MessageAction
              label="Regenerate"
              onClick={() => {
                playInteractionCue("tap", { emphasis: "subtle" });
                onRegenerate(message.id);
              }}
              tooltip="Regenerate"
            >
              <RefreshCwIcon />
            </MessageAction>
          </MessageActions>
        )}
      </Message>
    );
  }
);

ChatMessageRow.displayName = "ChatMessageRow";

function ChatComposerBridge({
  apiRef,
}: {
  apiRef: RefObject<{
    setInput: (value: string) => void;
    value: string;
  } | null>;
}) {
  const { textInput } = usePromptInputController();
  useEffect(() => {
    apiRef.current = {
      setInput: textInput.setInput,
      value: textInput.value,
    };
  }, [apiRef, textInput]);

  return null;
}

interface ChatGutterStyle extends CSSProperties {
  readonly "--chat-gutter-end": string;
  readonly "--chat-gutter-start": string;
}

// oxlint-disable-next-line react-doctor/no-giant-component -- the conversation controller owns chat runtime, restore, queue and composer in one lifecycle.
function ChatConversation({
  chatId,
  draftKey,
  initialMessages,
  isNewChat,
  landingPrompt,
}: {
  chatId: string;
  draftKey: string;
  initialMessages: UIMessage[];
  isNewChat: boolean;
  landingPrompt: string | undefined;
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

  let streamAnnouncement = "";

  if (isStreaming) {
    streamAnnouncement = "Director is responding.";
  } else if (isStreamFailure) {
    streamAnnouncement = "Director stopped responding because of an error.";
  } else if (messages.some((message) => message.role === "assistant")) {
    streamAnnouncement =
      "Director response complete. Review the latest message.";
  }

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

  const [queuedMessages, setQueuedMessages] = useState<
    readonly PromptInputMessage[]
  >([]);

  const queuedMessagesRef = useRef<readonly PromptInputMessage[]>([]);

  const composerApiRef = useRef<{
    setInput: (value: string) => void;
    value: string;
  } | null>(null);

  const reportSendError = useCallback(
    (sendError: Parameters<typeof logger.error>[1], composed?: PromptInputMessage) => {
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

  const [visibleMessageCount, setVisibleMessageCount] =
    useState(MESSAGE_WINDOW_STEP);

  const hiddenMessageCount = Math.max(
    0,
    displayMessages.length - visibleMessageCount
  );

  const visibleMessages =
    hiddenMessageCount > 0
      ? displayMessages.slice(hiddenMessageCount)
      : displayMessages;

  const loadEarlierAnchorRef = useRef<{
    scroller: HTMLElement;
    previousScrollHeight: number;
  } | null>(null);

  useLayoutEffect(() => {
    const anchor = loadEarlierAnchorRef.current;

    if (anchor === null) {
      return;
    }

    loadEarlierAnchorRef.current = null;
    const grown = anchor.scroller.scrollHeight - anchor.previousScrollHeight;

    if (grown > 0) {
      anchor.scroller.scrollTo({
        behavior: "instant",
        top: anchor.scroller.scrollTop + grown,
      });
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the anchor lives in a ref; this dependency exists so the effect re-runs after the window expands
  }, [hiddenMessageCount]);

  function loadEarlierMessages(event: ReactMouseEvent<HTMLButtonElement>) {
    const scroller = findScrollableAncestor(event.currentTarget);

    if (scroller !== null) {
      loadEarlierAnchorRef.current = {
        scroller,
        previousScrollHeight: scroller.scrollHeight,
      };
    }

    playInteractionCue("tap", { emphasis: "subtle" });
    setVisibleMessageCount((count) => count + MESSAGE_WINDOW_STEP);
  }

  const handleRegenerateMessage = useCallback(
    (messageId: string) => {
      void regenerateAssistant(messageId);
    },
    [regenerateAssistant]
  );

  const handleJumpToMessage = useCallback(
    (messageId: string) => {
      if (hiddenMessageCount > 0) {
        setVisibleMessageCount(messages.length);
        requestAnimationFrame(() => {
          scrollToSessionMessage(messageId);
        });

        return;
      }

      scrollToSessionMessage(messageId);
    },
    [hiddenMessageCount, messages.length]
  );

  const lastTextAssistantIndex = visibleMessages.findLastIndex(
    (message) =>
      message.role === "assistant" &&
      message.parts.some(
        (part) => part.type === "text" && part.text.trim() !== ""
      )
  );

  const trailingMessage = messages.at(-1);

  const retryAssistantMessageId =
    trailingMessage?.role === "assistant" ? trailingMessage.id : undefined;

  const [isSessionPanelOpen, setIsSessionPanelOpen] = useState(false);
  const { isLeftCollapsed, isRightCollapsed } = useChatSidebarLayout();

  const chatGutters = getChatSidebarGutters({
    isLeftCollapsed,
    isRightCollapsed,
  });

  const chatGutterStyle: ChatGutterStyle = {
    "--chat-gutter-end": `${chatGutters.end}px`,
    "--chat-gutter-start": `${chatGutters.start}px`,
  };

  const pendingQuestions = useMemo(
    () => extractPendingQuestions(displayMessages),
    [displayMessages]
  );

  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const countedCourseToolCallsRef = useRef(new Set<string>());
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

  useEffect(() => {
    let cancelled = false;
    const pending = [...queuedMessagesRef.current];

    if (!isStreaming && pending.length > 0) {
      queuedMessagesRef.current = [];
      void (async () => {
        await Promise.resolve();

        if (cancelled) {
          return;
        }

        setQueuedMessages(queuedMessagesRef.current);

        for (const message of pending) {
          if (cancelled) {
            break;
          }

          try {
            // oxlint-disable-next-line eslint/no-await-in-loop, react-doctor/async-await-in-loop -- queued turns must send one after another so each stream settles before the next starts
            await (message.text.trim().length > 0
              ? sendMessage({ files: message.files, text: message.text })
              : sendMessage({ files: message.files }));
          } catch (sendError: unknown) {
            reportSendError(sendError, message);
          }
        }
      })();
    }

    return () => {
      cancelled = true;
    };
  }, [isStreaming, sendMessage, reportSendError]);

  const streamSoundStateRef = useRef<"idle" | "running" | "stopped">("idle");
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

    if (shouldShowToast(error.message)) {
      toast.error(error.message);
    }
  }, [error]);

  useEffect(() => {
    if (isNewChat) {
      pruneNewChatDrafts(chatId);
    }
  }, [chatId, isNewChat]);

  const starterSuggestions = useMemo(
    () => starterSuggestionsForChat(chatId),
    [chatId]
  );

  function sendPendingQuestionAnswers(answersText: string) {
    stopSequenceRef.current += 1;
    clearChatStopped(chatId);
    void sendTextMessage(answersText);
  }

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

  return (
    <div className="flex size-full">
      <output aria-atomic="true" className="sr-only">
        {streamAnnouncement}
      </output>
      <div
        className="chat-gutter-padding flex min-w-0 flex-1 flex-col"
        style={chatGutterStyle}
      >
        <Conversation className="flex-1">
          <ConversationContent
            className={`mx-auto flex w-full max-w-3xl flex-col ${
              messages.length > 0 ? "mt-12" : ""
            }`}
          >
            {hiddenMessageCount > 0 && (
              <button
                className="border-border bg-card hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-ring text-muted-foreground hover:text-foreground mx-auto mb-1 flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm transition duration-150 focus-visible:ring-2 focus-visible:outline-none"
                onClick={loadEarlierMessages}
                type="button"
              >
                Load earlier messages
              </button>
            )}
            {messages.length === 0 && (
              <>
                <ConversationEmptyState
                  className="min-h-[50vh] flex-1"
                  description="Type a message below to get started."
                  icon={<SparklesIcon className="size-6" />}
                  title="What do you want to learn?"
                />
                {!isStreaming && (
                  <div className="mx-auto grid w-full max-w-2xl gap-2 px-2 sm:grid-cols-2">
                    {starterSuggestions.map((suggestion) => (
                      <button
                        className="group border-border bg-card hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-ring text-muted-foreground hover:text-foreground flex items-start justify-between gap-3 rounded-lg border px-3.5 py-3 text-left text-sm leading-5 transition duration-150 focus-visible:ring-2 focus-visible:outline-none"
                        key={suggestion}
                        onClick={() => {
                          playInteractionCue("tap", { emphasis: "subtle" });
                          void sendTextMessage(suggestion);
                        }}
                        type="button"
                      >
                        <span className="text-pretty">{suggestion}</span>
                        <ArrowUpRightIcon
                          aria-hidden="true"
                          className="text-muted-foreground/60 group-hover:text-foreground mt-0.5 size-3.5 shrink-0 transition-colors"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {visibleMessages.map((message, messageIndex) => (
              <ChatMessageRow
                isLastTextAssistant={messageIndex === lastTextAssistantIndex}
                isStreaming={isStreaming}
                key={message.id}
                message={message}
                onRegenerate={handleRegenerateMessage}
              />
            ))}
            {streamErrorMessage !== null && !isStreaming && (
              <div
                className="border-destructive/30 bg-destructive/5 mt-2 flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
                role="alert"
              >
                <p className="text-destructive flex min-w-0 items-start gap-2 text-sm leading-5">
                  <TriangleAlertIcon
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0"
                  />
                  <span className="min-w-0 break-words">
                    {streamErrorMessage}
                  </span>
                </p>
                <Button
                  className="shrink-0 self-end sm:self-auto"
                  onClick={() => {
                    void regenerateAssistant(retryAssistantMessageId);
                  }}
                  size="sm"
                  variant="outline"
                >
                  <RefreshCwIcon aria-hidden="true" />
                  Try again
                </Button>
              </div>
            )}
          </ConversationContent>
          <ConversationScrollButton />
        </Conversation>

        <div className="shrink-0 px-5 pb-5">
          <div className="mx-auto w-full max-w-3xl space-y-3">
            {queuedMessages.map((message, messageIndex) => (
              <div
                className="border-border bg-muted/30 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
                key={`queued-${messageIndex}`}
              >
                <ClockIcon
                  aria-hidden="true"
                  className="text-muted-foreground size-3.5 shrink-0"
                />
                <span className="text-foreground max-w-[45%] min-w-0 truncate">
                  {message.text.trim().length > 0
                    ? message.text
                    : "Your attachment"}
                </span>
                <span className="text-muted-foreground min-w-0 flex-1 truncate">
                  Queued — it will send when the Director finishes
                </span>
                <button
                  aria-label="Remove queued message"
                  className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -m-1 shrink-0 rounded-md p-2 transition-colors focus-visible:ring-2 focus-visible:outline-none"
                  onClick={() => {
                    removeQueuedMessage(messageIndex);
                  }}
                  type="button"
                >
                  <XIcon aria-hidden="true" className="size-3" />
                </button>
              </div>
            ))}
            <PromptInputProvider>
              <ChatDraftSync draftKey={draftKey} />
              <ChatComposerBridge apiRef={composerApiRef} />
              {landingPrompt !== undefined && (
                <ChatComposerSeed text={landingPrompt} />
              )}
              <PromptInput
                accept={CHAT_ATTACHMENT_ACCEPT}
                globalDrop
                maxFiles={5}
                maxFileSize={MAX_CHAT_ATTACHMENT_BYTES}
                multiple
                onError={(submitError) => {
                  if (shouldShowToast(submitError.message)) {
                    toast.error(submitError.message);
                  }
                }}
                onSubmit={handleMessageSubmit}
              >
                {Option.isSome(pendingQuestions) ? (
                  <PendingQuestionsPanel
                    busy={isStreaming}
                    onAnswered={sendPendingQuestionAnswers}
                    pendingQuestions={pendingQuestions.value}
                  />
                ) : (
                  <>
                    <PromptInputAttachmentsDisplay />
                    <PromptInputReposDisplay
                      onRemove={removeStagedRepo}
                      repos={stagedRepos}
                    />
                    <PromptInputBody>
                      <PromptInputTextareaWithGitHubRepos
                        onStageRepos={stageRepos}
                        placeholder="Ask a question or name a skill to learn"
                      />
                    </PromptInputBody>
                    <PromptInputFooter>
                      <PromptInputTools>
                        <PromptInputActionAddAttachmentsButton />
                        <PromptInputButton
                          aria-label="Session files"
                          className="lg:hidden"
                          onClick={() => {
                            setIsSessionPanelOpen(true);
                          }}
                          variant="ghost"
                        >
                          <PanelRightIcon className="size-4" />
                          <span>Files</span>
                        </PromptInputButton>
                      </PromptInputTools>
                      <PromptInputSubmit
                        disabled={false}
                        onStop={handleMessageStop}
                        status={status}
                      />
                    </PromptInputFooter>
                  </>
                )}
              </PromptInput>
            </PromptInputProvider>
          </div>
        </div>
      </div>

      <ChatSessionPanel
        messages={displayMessages}
        mobileOpen={isSessionPanelOpen}
        onCloseMobile={() => {
          setIsSessionPanelOpen(false);
        }}
        onJumpToMessage={handleJumpToMessage}
      />
      <RabbitHoleHost
        chatId={chatId}
        onSendPrompt={(prompt) => {
          void sendTextMessage(prompt);
        }}
      />
    </div>
  );
}

function ChatHistoryError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex size-full items-center justify-center p-6">
      <div
        className="surface-card w-full max-w-sm p-6 text-center"
        role="alert"
      >
        <h1 className="text-lg font-semibold">
          Couldn’t load this conversation
        </h1>
        <p className="text-muted-foreground mt-2 text-sm leading-6">
          Your saved messages have not been replaced. Retry to restore the
          transcript before continuing.
        </p>
        <Button className="mt-5" onClick={onRetry} size="sm">
          Retry loading history
        </Button>
      </div>
    </div>
  );
}

export default function Chat({
  chatId,
  landingPrompt,
  persistedMessages,
}: {
  chatId: string;
  landingPrompt?: string | undefined;
  persistedMessages?: readonly PersistedChatMessageRecord[] | undefined;
}) {
  const restored = useRestoredMessages(persistedMessages);

  if (restored.state.status === "restoring") {
    return <ChatSkeleton />;
  }

  if (restored.state.status === "error") {
    const handleRetry = restored.retry;

    return <ChatHistoryError onRetry={handleRetry} />;
  }

  const isNewChat = persistedMessages === undefined;

  return (
    <ChatConversation
      chatId={chatId}
      draftKey={isNewChat ? newChatDraftKey(chatId) : chatId}
      initialMessages={restored.state.messages}
      isNewChat={isNewChat}
      landingPrompt={isNewChat ? landingPrompt : undefined}
    />
  );
}
