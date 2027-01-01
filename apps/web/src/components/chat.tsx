import type { UIMessage } from "ai";
import { useState } from "react";
import type { CSSProperties } from "react";

import ChatSessionPanel from "@/components/chat-session-panel";
import {
  getChatSidebarGutters,
  useChatSidebarLayout,
} from "@/components/chat-sidebar-layout";
import { ChatComposer } from "@/components/chat/chat-composer";
import {
  ChatHistoryError,
  useRestoredMessages,
} from "@/components/chat/chat-history-restore";
import type { PersistedChatMessageRecord } from "@/components/chat/chat-history-restore";
import { ChatSkeleton } from "@/components/chat/chat-notes";
import { ChatTranscript } from "@/components/chat/chat-transcript";
import { useChatConversation } from "@/components/chat/use-chat-conversation";
import { RabbitHoleHost } from "@/components/rabbit-hole/rabbit-hole-host";
import { newChatDraftKey } from "@/utils/chat-drafts";

export { ChatSkeleton } from "@/components/chat/chat-notes";

export type { PersistedChatMessageRecord } from "@/components/chat/chat-history-restore";

interface ChatGutterStyle extends CSSProperties {
  readonly "--chat-gutter-end": string;
  readonly "--chat-gutter-start": string;
}

function ChatConversation({
  chatId,
  draftKey,
  initialMessages,
  isNewChat,
}: {
  chatId: string;
  draftKey: string;
  initialMessages: UIMessage[];
  isNewChat: boolean;
}) {
  const conversation = useChatConversation({
    chatId,
    draftKey,
    initialMessages,
    isNewChat,
  });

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

  return (
    <div className="flex size-full min-h-0 min-w-0">
      <output aria-atomic="true" className="sr-only">
        {conversation.streamAnnouncement}
      </output>
      <div
        className="chat-gutter-padding flex min-h-0 min-w-0 flex-1 flex-col"
        style={chatGutterStyle}
      >
        <ChatTranscript
          chatId={chatId}
          hasMessages={conversation.hasMessages}
          hiddenMessageCount={conversation.hiddenMessageCount}
          isStopped={conversation.isStopped}
          isStreaming={conversation.isStreaming}
          lastTextAssistantIndex={conversation.lastTextAssistantIndex}
          onLoadEarlierMessages={conversation.handleLoadEarlierMessages}
          onRegenerateMessage={conversation.handleRegenerateMessage}
          onRetryStream={conversation.handleRetryStream}
          onSendSuggestion={conversation.handleSendSuggestion}
          streamErrorMessage={conversation.streamErrorMessage}
          visibleMessages={conversation.visibleMessages}
        />
        <ChatComposer
          composerApiRef={conversation.composerApiRef}
          draftKey={draftKey}
          isStreaming={conversation.isStreaming}
          onOpenSessionPanel={() => {
            setIsSessionPanelOpen(true);
          }}
          onPendingAnswers={conversation.handlePendingAnswers}
          onRemoveQueuedMessage={conversation.handleRemoveQueuedMessage}
          onRemoveStagedRepo={conversation.handleRemoveStagedRepo}
          onStageRepos={conversation.handleStageRepos}
          onStop={conversation.handleMessageStop}
          onSubmit={conversation.handleMessageSubmit}
          pendingQuestions={conversation.pendingQuestions}
          queuedMessages={conversation.queuedMessages}
          stagedRepos={conversation.stagedRepos}
          status={conversation.status}
        />
      </div>

      <ChatSessionPanel
        messages={conversation.displayMessages}
        mobileOpen={isSessionPanelOpen}
        onCloseMobile={() => {
          setIsSessionPanelOpen(false);
        }}
        onJumpToMessage={conversation.handleJumpToMessage}
      />
      <RabbitHoleHost
        chatId={chatId}
        onSendPrompt={(prompt) => {
          void conversation.sendTextMessage(prompt);
        }}
      />
    </div>
  );
}

export default function Chat({
  chatId,
  persistedMessages,
}: {
  chatId: string;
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
    />
  );
}
