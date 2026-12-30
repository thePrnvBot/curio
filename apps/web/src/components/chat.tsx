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

import ChatSessionPanel, {
  findScrollableAncestor,
  scrollToSessionMessage,
} from "@/components/chat-session-panel";
import {
  getChatSidebarGutters,
  useChatSidebarLayout,
} from "@/components/chat-sidebar-layout";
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
import {
  extractPendingQuestions,
  PendingQuestionsPanel,
} from "@/components/chat/chat-questions";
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

/** GitHub repository links in user messages render as repo chips. */
const USER_MESSAGE_COMPONENTS = {
  a: GitHubRepoLink,
} as NonNullable<MessageResponseProps["components"]>;

/**
 * Curated starter prompts, rotated per chat surface so returning learners
 * keep meeting fresh ideas instead of one frozen quartet.
 */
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

/** Pure: `count` suggestions from the pool, starting `rotation` in. */
export function starterSuggestionsForRotation(
  rotation: number,
  count: number = STARTER_SUGGESTION_COUNT
): readonly string[] {
  const poolLength = STARTER_SUGGESTIONS_POOL.length;
  const offset = ((rotation % poolLength) + poolLength) % poolLength;
  const suggestions: string[] = [];
  for (let index = 0; index < Math.min(count, poolLength); index += 1) {
    // The modulo keeps the lookup in range; the guard narrows for
    // noUncheckedIndexedAccess without asserting the invariant away.
    const suggestion = STARTER_SUGGESTIONS_POOL[(offset + index) % poolLength];
    if (suggestion !== undefined) {
      suggestions.push(suggestion);
    }
  }
  return suggestions;
}

/**
 * The conversation's slice of the starter pool, chosen from its id: the
 * same chat always shows the same prompts, while every new chat lands on a
 * different rotation. Pure — no render-time mutation.
 */
export function starterSuggestionsForChat(chatId: string): readonly string[] {
  let hash = 0;
  for (let index = 0; index < chatId.length; index += 1) {
    // Code points (not UTF-16 units) keep emoji-bearing ids distinct; the
    // modulus replaces the usual 32-bit bitwise wrap.
    const codePoint = chatId.codePointAt(index) ?? 0;
    hash = (hash * 31 + codePoint) % 2_147_483_647;
  }
  return starterSuggestionsForRotation(hash % STARTER_SUGGESTIONS_POOL.length);
}

type RestoredMessagesState =
  | { readonly status: "restoring" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly messages: UIMessage[] };

interface RestoredMessagesResult {
  readonly state: RestoredMessagesState;
  readonly retry: () => void;
}

/** How many trailing messages render at once in a long transcript. */
const MESSAGE_WINDOW_STEP = 50;

function useRestoredMessages(
  persistedMessages: readonly PersistedChatMessageRecord[] | undefined
): RestoredMessagesResult {
  // The Chat component is keyed by chat id, so this mount owns exactly one
  // transcript. Capture the first server snapshot: a background query refresh
  // may hand the same route a new array identity, and re-validating it on
  // every fetch would waste work (and could surface a spurious restore toast)
  // while the live Chat instance already holds the current messages.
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
    if (initialMessages === undefined || initialMessages.length === 0) {
      return;
    }
    let cancelled = false;

    async function restorePersistedMessages(
      records: readonly PersistedChatMessageRecord[]
    ): Promise<void> {
      try {
        const messages = await restoreUIMessages(records);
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

    restorePersistedMessages(initialMessages);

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
): ReactNode {
  if (part.type === "text") {
    return part.text.length > 0 ? (
      <MessageResponse key={partIndex}>{part.text}</MessageResponse>
    ) : null;
  }

  if (part.type === "reasoning") {
    // No thought traces yet (either not streamed or the model emits none) —
    // don't render the thinking dropdown.
    if (part.text.trim().length === 0) {
      return null;
    }
    return (
      <Reasoning
        defaultOpen={false}
        // Aborts and errors leave the in-flight part at "streaming"; the
        // global status tells us the stream is truly over.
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

/** Parts that need full message width (tool cards, artifacts, files). */
function isStructuralPart(part: MessagePart): boolean {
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

function renderCreateCoursePart(
  part: ToolUIPart,
  structuralKey: string
): ReactNode {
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

function renderCreateLessonPart(
  part: ToolUIPart,
  structuralKey: string
): ReactNode {
  // Streaming chunk progress: each filled lesson is its own tiny note
  // while the course builds up.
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

function renderStructuralPart(part: MessagePart, partIndex: number): ReactNode {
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
    // Web tool calls render as collapsible cards, live: running while the
    // Director searches, completed once committed.
    return <WebToolView key={structuralKey} parts={[part]} />;
  }
  if (part.type === TOOL_RABBIT_HOLE) {
    return <RabbitHoleToolCard key={structuralKey} parts={[part]} />;
  }
  if (part.type !== TOOL_CREATE_ARTIFACT) {
    return null;
  }
  // The artifact content is always rendered in the chat when the publish
  // succeeded; the tool card below is just run info.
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

/**
 * Repeated calls of the same tool fold into the first call's card: the title
 * carries the count and expanding the card reveals every call's content.
 */
function renderGroupedToolParts(
  parts: readonly ToolUIPart[],
  structuralKey: string
): ReactNode {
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

/**
 * User parts stay on the user's side: text in the secondary bubble and file
 * attachments right-aligned below it. They never render through the
 * structural (assistant/tool) path.
 */
export function renderUserMessageParts(
  message: UIMessage
): readonly ReactNode[] {
  const rendered: ReactNode[] = [];
  const hasFileParts = message.parts.some((part) => part.type === "file");
  for (const [partIndex, part] of message.parts.entries()) {
    if (part.type === "text" && part.text.length > 0) {
      // Hide the old attachments-only placeholder written by earlier builds.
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

/**
 * Renders message parts in their original order. Consecutive text/reasoning
 * parts share one `MessageContent` block; tool, artifact and file parts break
 * out to full width. This keeps an answer that follows a tool call *below*
 * the tool card instead of hoisting every text block above it.
 */
function renderMessageParts(
  message: UIMessage,
  isStreaming: boolean
): readonly ReactNode[] {
  if (message.role === "user") {
    return renderUserMessageParts(message);
  }

  const rendered: ReactNode[] = [];
  let inlineNodes: ReactNode[] = [];
  let inlineStart: number | null = null;

  const flushInlineNodes = (): void => {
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
          // Already folded into the first call's card.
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
    if (inlineStart === null) {
      inlineStart = partIndex;
    }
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
      .filter((part) => part.type === "text")
      .map((part) => (part.type === "text" ? part.text : ""))
      .join("\n\n");

    return (
      <Message data-message-id={message.id} from={message.role} tabIndex={-1}>
        {renderMessageParts(message, isStreaming)}

        {isAssistant && isLastTextAssistant && !isStreaming && (
          <MessageActions>
            <MessageAction
              label="Copy response"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(messageText);
                  playInteractionCue("tap", { emphasis: "subtle" });
                  toast.success("Copied to clipboard");
                } catch {
                  toast.error("Copy failed");
                }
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

/**
 * The composer's text state lives in the provider below ChatConversation;
 * this bridge keeps the parent's ref current with the latest value and a
 * setter, so a rejected send can put the learner's words back.
 */
function ChatComposerBridge({
  apiRef,
}: {
  apiRef: RefObject<{
    setInput: (value: string) => void;
    value: string;
  } | null>;
}): null {
  const { textInput } = usePromptInputController();
  useEffect(() => {
    apiRef.current = {
      setInput: textInput.setInput,
      value: textInput.value,
    };
  }, [apiRef, textInput]);
  return null;
}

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
  // The Chat instance lives outside the React tree: navigating away to
  // another conversation never tears an in-flight stream down, and coming
  // back reattaches to the same instance mid-stream. `resume` also asks the
  // server for a durable run replay on mount, so a chat that kept streaming
  // while the page was closed catches up when it is reopened.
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
  // The runtime keeps the last failure after the SDK's auto-resume cycle
  // clears `error`, so the transcript still explains a dead run on return.
  const runtimeStreamError = useSyncExternalStore(
    subscribeToChatStreamError,
    () => getChatStreamError(chatId),
    () => null
  );
  // null hides both transient tail-cap reconnects and an absent error.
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
  // GitHub links pasted into the composer become chips; the URL is appended
  // to the outgoing message so the Director still receives the full link.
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
  // Follow-ups typed while the Director streams are queued and sent when
  // the run settles; the composer never locks up mid-answer.
  const [queuedMessages, setQueuedMessages] = useState<
    readonly PromptInputMessage[]
  >([]);
  const queuedMessagesRef = useRef<readonly PromptInputMessage[]>([]);
  // The composer's text lives in the provider below this component; the
  // bridge keeps a ref to it so a rejected send can put the text back.
  const composerApiRef = useRef<{
    setInput: (value: string) => void;
    value: string;
  } | null>(null);

  const reportSendError = useCallback(
    (sendError: unknown, composed?: PromptInputMessage) => {
      logger.error("Failed to send chat message", sendError);
      playInteractionCue("error", { emphasis: "subtle" });
      // A rejected send must not eat the learner's words: keep the draft
      // and put the text back into the composer unless something new was
      // typed in the meantime.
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
    async (text: string): Promise<void> => {
      try {
        await sendMessage({ text });
      } catch (sendError: unknown) {
        reportSendError(sendError, { files: [], text });
      }
    },
    [reportSendError, sendMessage]
  );
  const regenerateAssistant = useCallback(
    async (messageId?: string): Promise<void> => {
      playInteractionCue("tap", { emphasis: "subtle" });
      // A retry is a fresh turn: invalidate any pending server stop fetch and
      // cancel a scheduled reconnect for the failed run before rerunning.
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

  // Long transcripts render through a sliding window of the most recent
  // messages; earlier history is one click away and slices locally.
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

  // After expanding the window, the freshly prepended rows would shove the
  // viewport down; keep the reader anchored where they clicked from.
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

  function loadEarlierMessages(
    event: ReactMouseEvent<HTMLButtonElement>
  ): void {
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

  // A session-panel jump may target a message outside the rendered window;
  // expand to the whole transcript first, then scroll once the rows commit.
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

  // Actions belong under the last assistant message that actually has prose;
  // artifact-only messages are not a copy/regenerate target.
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
  const chatGutterStyle = {
    "--chat-gutter-start": `${chatGutters.start}px`,
    "--chat-gutter-end": `${chatGutters.end}px`,
  } as CSSProperties;
  const pendingQuestions = useMemo(
    () => extractPendingQuestions(displayMessages),
    [displayMessages]
  );
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  // Streamed course chunks: every scaffold/lesson tool completion refreshes
  // the Courses queries, so the course page fills in live while the Director
  // works instead of waiting for the whole stream to end. Only the trailing
  // message can still gain parts, so this never rescans the whole transcript.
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

  // Show the left-to-right pulse in the right sidebar while this stream
  // runs, and fire the data-refresh once it settles (even on stop/error).
  const wasStreamingRef = useRef(false);
  useEffect(() => {
    if (isStreaming) {
      if (!wasStreamingRef.current) {
        wasStreamingRef.current = true;
        // The activity title is derived once per run; the effect re-runs on
        // every token, but recomputing the title there is wasted work.
        markChatStreaming(chatId, deriveFallbackChatTitle(messages));
      }
      return;
    }
    if (!wasStreamingRef.current) {
      return;
    }
    wasStreamingRef.current = false;
    markChatIdle(chatId);
    // Query invalidation lives in the auth layout's finish subscription so
    // it also runs when this conversation is not mounted.
  }, [chatId, isStreaming, messages]);

  // Queued follow-ups send once the Director's current run settles; each
  // send awaits its own stream, so a queue drains as chained turns.
  useEffect(() => {
    if (isStreaming) {
      return;
    }
    const pending = queuedMessagesRef.current;
    if (pending.length === 0) {
      return;
    }
    // Claim the queue synchronously (a ref, not state) so a re-fired effect
    // or a StrictMode double pass cannot drain the same batch twice.
    queuedMessagesRef.current = [];
    void (async () => {
      // One microtask keeps every state write out of the effect's
      // synchronous body; no user input can land before it.
      await Promise.resolve();
      setQueuedMessages(queuedMessagesRef.current);
      for (const message of pending) {
        try {
          // Attachments-only follow-ups carry no placeholder text.
          // oxlint-disable-next-line eslint/no-await-in-loop -- queued turns must send one after another so each stream settles before the next starts
          await (message.text.trim().length > 0
            ? sendMessage({ files: message.files, text: message.text })
            : sendMessage({ files: message.files }));
        } catch (sendError: unknown) {
          reportSendError(sendError, message);
        }
      }
    })();
  }, [isStreaming, sendMessage, reportSendError]);

  // Sound: fire outcome cues when a watched stream settles. Stop gets its
  // own cue in the submit button's onStop handler.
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

  // Surface stream failures when this conversation is being watched. The
  // replay tail's cap signal is a scheduled reconnect, not a failure the
  // learner can act on — the runtime reattaches silently.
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

  // Each unsaved conversation owns its draft key; every other unsaved-chat
  // draft belongs to a surface the learner abandoned, so prune them.
  useEffect(() => {
    if (isNewChat) {
      pruneNewChatDrafts(chatId);
    }
  }, [chatId, isNewChat]);

  // Starter suggestions rotate per chat surface (pure slice of the pool).
  const starterSuggestions = useMemo(
    () => starterSuggestionsForChat(chatId),
    [chatId]
  );

  function sendPendingQuestionAnswers(answersText: string): void {
    stopSequenceRef.current += 1;
    clearChatStopped(chatId);
    void sendTextMessage(answersText);
  }

  function enqueueMessage(message: PromptInputMessage): void {
    queuedMessagesRef.current = [...queuedMessagesRef.current, message];
    setQueuedMessages(queuedMessagesRef.current);
    playInteractionCue("tap", { emphasis: "subtle" });
    toast.success("Queued — it will send when the Director finishes");
  }

  function removeQueuedMessage(messageIndex: number): void {
    queuedMessagesRef.current = queuedMessagesRef.current.filter(
      (_message, index) => index !== messageIndex
    );
    setQueuedMessages(queuedMessagesRef.current);
  }

  function handleMessageSubmit(message: PromptInputMessage): void {
    if (Option.isSome(pendingQuestions)) {
      // The question panel owns the input while questions are unanswered
      if (message.text.trim().length > 0) {
        sendPendingQuestionAnswers(message.text);
      }
      return;
    }

    const messageText = appendGitHubRepoRefs(message.text, stagedRepos);
    const hasText = messageText.trim().length > 0;
    // Files the browser could not type (most code files) are readable text by
    // extension; normalizing here means the provider turns them into text
    // instead of rejecting an empty media type.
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

    // While the Director streams, Enter queues the follow-up; it sends the
    // moment the current run settles, and Stop stays available either way.
    if (isStreaming) {
      setStagedRepos([]);
      enqueueMessage({ files, text: messageText });
      return;
    }

    stopSequenceRef.current += 1;
    clearChatStopped(chatId);
    playInteractionCue("tap");
    setStagedRepos([]);

    // `sendMessage` resolves only once the whole response stream finishes.
    // Returning that promise would keep the submitted text in the input until
    // then, so dispatch it in the background and let PromptInput clear the
    // textarea and staged attachments immediately.
    void (async () => {
      try {
        // Attachments-only messages carry no placeholder text.
        await (hasText
          ? sendMessage({ files, text: messageText })
          : sendMessage({ files }));
      } catch (sendError: unknown) {
        reportSendError(sendError, { files, text: messageText });
      }
    })();
  }

  function handleMessageStop(): void {
    playInteractionCue("close");
    // Consumed before the settle effect runs, so a stopped stream doesn't
    // also play the ready cue.
    streamSoundStateRef.current = "idle";
    const stopSequence = stopSequenceRef.current;
    markChatStopped(chatId);
    stop();

    // The generation is detached from the request, so the stop button must
    // also tell the server run to settle. Once it has, the persisted partial
    // replaces whatever partial text the local stream managed to show.
    void (async () => {
      try {
        const abortResponse = await fetch(
          `/api/chat/${encodeURIComponent(chatId)}/abort`,
          { credentials: "include", method: "POST" }
        );
        if (!abortResponse.ok) {
          // 404: nothing was running server-side; the local settle is enough.
          if (abortResponse.status !== 404) {
            logger.error(
              "Abort endpoint failed",
              abortResponse.status,
              await abortResponse.text().catch(() => "")
            );
          }
          return;
        }
        // A new submit (or navigation to another chat) happened while the
        // abort settled: never overwrite newer local state with this fetch.
        if (
          stopSequenceRef.current !== stopSequence ||
          isStreamingRef.current
        ) {
          return;
        }
        const chatDetail = await queryClient.fetchQuery(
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
        className="flex min-w-0 flex-1 flex-col lg:pr-[var(--chat-gutter-end)] lg:pl-[var(--chat-gutter-start)]"
        style={chatGutterStyle}
      >
        <Conversation className="flex-1">
          <ConversationContent className="mx-auto flex w-full max-w-3xl flex-col px-5 py-8">
            {hiddenMessageCount > 0 && (
              <button
                className="border-border bg-card hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-ring text-muted-foreground hover:text-foreground mx-auto mb-1 flex items-center gap-2 rounded-lg border px-3.5 py-2 text-[13px] transition-[color,border-color,background-color] duration-150 focus-visible:ring-2 focus-visible:outline-none"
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
                        className="group border-border bg-card hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-ring text-muted-foreground hover:text-foreground flex items-start justify-between gap-3 rounded-lg border px-3.5 py-3 text-left text-[13px] leading-5 transition-[color,border-color,background-color] duration-150 focus-visible:ring-2 focus-visible:outline-none"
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
                onRegenerate={regenerateAssistant}
              />
            ))}
            {streamErrorMessage !== null && !isStreaming && (
              <div
                className="border-destructive/30 bg-destructive/5 mt-2 flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
                role="alert"
              >
                <p className="text-destructive flex min-w-0 items-start gap-2 text-[13px] leading-5">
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
                className="border-border bg-muted/30 flex items-center gap-2 rounded-lg border px-3 py-2 text-[13px]"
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
            {/* The provider keeps the draft text and staged attachments alive
              while the questionnaire panel temporarily replaces the input. */}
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
                  /* While the Director is asking, the input area IS the
                    questionnaire: no textarea, no tools, no submit button. */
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

      {/* Right-hand session tracker: artifacts, files, audio, video, links. */}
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
        <p className="text-muted-foreground mt-2 text-[13px] leading-6">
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

  // useChat only reads `messages` on mount, so the conversation component
  // must not exist before the restored history is ready.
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
