import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@curio/ui/components/ai-elements/conversation";
import type { UIMessage } from "ai";
import type { MouseEvent as ReactMouseEvent } from "react";

import { ChatMessageRow } from "@/components/chat/chat-message-row";
import { ChatStarterState } from "@/components/chat/chat-starters";
import { ChatStreamError } from "@/components/chat/chat-stream-error";

export function ChatTranscript({
  chatId,
  hasMessages,
  hiddenMessageCount,
  isStreaming,
  lastTextAssistantIndex,
  onLoadEarlierMessages,
  onRegenerateMessage,
  onRetryStream,
  onSendSuggestion,
  streamErrorMessage,
  visibleMessages,
}: {
  readonly chatId: string;
  readonly hasMessages: boolean;
  readonly hiddenMessageCount: number;
  readonly isStreaming: boolean;
  readonly lastTextAssistantIndex: number;
  readonly onLoadEarlierMessages: (
    event: ReactMouseEvent<HTMLButtonElement>
  ) => void;
  readonly onRegenerateMessage: (messageId: string) => void;
  readonly onRetryStream: () => void;
  readonly onSendSuggestion: (suggestion: string) => void;
  readonly streamErrorMessage: string | null;
  readonly visibleMessages: readonly UIMessage[];
}) {
  return (
    <Conversation className="flex-1">
      <ConversationContent
        className={`mx-auto flex w-full max-w-3xl flex-col ${
          hasMessages ? "mt-12" : ""
        }`}
      >
        {hiddenMessageCount > 0 && (
          <button
            className="border-border bg-card hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-ring text-muted-foreground hover:text-foreground mx-auto mb-1 flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm transition duration-150 focus-visible:ring-2 focus-visible:outline-none"
            onClick={onLoadEarlierMessages}
            type="button"
          >
            Load earlier messages
          </button>
        )}
        {!hasMessages && (
          <ChatStarterState
            chatId={chatId}
            isStreaming={isStreaming}
            onSendSuggestion={onSendSuggestion}
          />
        )}

        {visibleMessages.map((message, messageIndex) => (
          <ChatMessageRow
            isLastTextAssistant={messageIndex === lastTextAssistantIndex}
            isStreaming={isStreaming}
            key={message.id}
            message={message}
            onRegenerate={onRegenerateMessage}
          />
        ))}
        {streamErrorMessage !== null && !isStreaming && (
          <ChatStreamError
            message={streamErrorMessage}
            onRetry={onRetryStream}
          />
        )}
      </ConversationContent>
      <ConversationScrollButton />
    </Conversation>
  );
}
