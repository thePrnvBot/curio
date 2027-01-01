import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@curio/ui/components/ai-elements/conversation";
import type { UIMessage } from "ai";
import { SquareIcon } from "lucide-react";
import type { MouseEvent as ReactMouseEvent } from "react";

import { ChatMessageRow } from "@/components/chat/chat-message-row";
import { ChatStarterState } from "@/components/chat/chat-starters";
import { ChatStreamError } from "@/components/chat/chat-stream-error";

export function ChatTranscript({
  chatId,
  hasMessages,
  hiddenMessageCount,
  isStopped,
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
  readonly isStopped: boolean;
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
  const lastVisibleMessage = visibleMessages.at(-1);

  const stoppedAssistantHasText =
    lastVisibleMessage?.role === "assistant" &&
    lastVisibleMessage.parts.some(
      (part) => part.type === "text" && part.text.trim() !== ""
    );

  return (
    <Conversation className="flex-1">
      <ConversationContent className="mx-auto mt-20 flex w-full max-w-3xl flex-col md:mt-12">
        {hiddenMessageCount > 0 && (
          <button
            className="border-border bg-card hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-ring text-muted-foreground hover:text-foreground mx-auto mb-1 flex shrink-0 items-center gap-2 rounded-lg border px-3.5 py-2 text-sm transition duration-150 focus-visible:ring-2 focus-visible:outline-none"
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
        {isStopped && !isStreaming && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 self-start text-xs">
            <p className="text-muted-foreground flex items-center gap-1.5">
              <SquareIcon aria-hidden="true" className="size-3" />
              Response stopped
            </p>
            {stoppedAssistantHasText ? null : (
              <button
                className="text-foreground hover:text-primary focus-visible:ring-ring rounded-sm px-1 text-sm font-medium underline underline-offset-2 transition-colors focus-visible:ring-2 focus-visible:outline-none"
                onClick={onRetryStream}
                type="button"
              >
                Retry
              </button>
            )}
          </div>
        )}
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
