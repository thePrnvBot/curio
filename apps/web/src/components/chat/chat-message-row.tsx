import {
  Message,
  MessageAction,
  MessageActions,
} from "@curio/ui/components/ai-elements/message";
import type { UIMessage } from "ai";
import { CopyIcon, RefreshCwIcon } from "lucide-react";
import { memo } from "react";
import { toast } from "sonner";

import { renderMessageParts } from "@/components/chat/chat-message-parts";
import { playInteractionCue } from "@/utils/sound";

export const ChatMessageRow = memo(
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
      <Message
        className="min-w-0 scroll-mt-24 md:scroll-mt-20"
        data-message-id={message.id}
        from={message.role}
        tabIndex={-1}
      >
        {renderMessageParts(message, isStreaming)}

        {isAssistant && isLastTextAssistant && !isStreaming && (
          <MessageActions>
            {messageText.trim().length > 0 ? (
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
            ) : null}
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
