"use client";

import { Button } from "@curio/ui/components/button";
import type { UIMessage } from "ai";
import { cn } from "cn";
import { ArrowDownIcon, DownloadIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useCallback, useSyncExternalStore } from "react";
import { StickToBottom, useStickToBottomContext } from "use-stick-to-bottom";

export type ConversationProps = ComponentProps<typeof StickToBottom>;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function getBrowserWindow() {
  if (!("window" in globalThis)) {
    return null;
  }

  const browserWindow = globalThis.window;

  if (browserWindow.matchMedia === undefined) {
    return null;
  }

  return browserWindow;
}

function subscribeToMotionPreference(onChange: () => void) {
  const browserWindow = getBrowserWindow();

  if (browserWindow === null) {
    return () => {};
  }

  const query = browserWindow.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", onChange);

  return () => {
    query.removeEventListener("change", onChange);
  };
}

function reducedMotionSnapshot() {
  const browserWindow = getBrowserWindow();

  return (
    browserWindow !== null &&
    browserWindow.matchMedia(REDUCED_MOTION_QUERY).matches
  );
}

export const Conversation = ({ className, ...props }: ConversationProps) => {
  const reduceMotion = useSyncExternalStore(
    subscribeToMotionPreference,
    reducedMotionSnapshot,
    () => false
  );

  return (
    <StickToBottom
      aria-live="off"
      className={cn(
        "relative flex-1 overflow-y-hidden overscroll-none",
        className
      )}
      data-slot="conversation"
      initial={reduceMotion ? "instant" : "smooth"}
      resize={reduceMotion ? "instant" : "smooth"}
      role="log"
      {...props}
    />
  );
};

export type ConversationContentProps = ComponentProps<
  typeof StickToBottom.Content
>;

export const ConversationContent = ({
  className,
  ...props
}: ConversationContentProps) => (
  <StickToBottom.Content
    className={cn("flex flex-col gap-7 p-4", className)}
    data-slot="conversation-content"
    {...props}
  />
);

export type ConversationEmptyStateProps = ComponentProps<"div"> & {
  title?: string;
  description?: string;
  icon?: ReactNode;
};

export const ConversationEmptyState = ({
  className,
  title = "No messages yet",
  description = "Start a conversation to see messages here",
  icon,
  children,
  ...props
}: ConversationEmptyStateProps) => (
  <div
    className={cn(
      "flex size-full flex-col items-center justify-center gap-4 p-8 text-center",
      className
    )}
    data-slot="conversation-empty-state"
    {...props}
  >
    {children ?? (
      <>
        {icon !== undefined &&
          icon !== null &&
          icon !== false &&
          icon !== "" &&
          icon !== 0 && (
            <div className="border-border bg-card text-muted-foreground flex size-11 items-center justify-center rounded-xl border shadow-xs">
              {icon}
            </div>
          )}
        <div className="space-y-1.5">
          <h3 className="text-lg font-medium tracking-tight sm:text-lg">
            {title}
          </h3>
          {description !== undefined && description !== "" && (
            <p className="text-muted-foreground text-sm leading-6">
              {description}
            </p>
          )}
        </div>
      </>
    )}
  </div>
);

export type ConversationScrollButtonProps = ComponentProps<typeof Button>;

export const ConversationScrollButton = ({
  className,
  ...props
}: ConversationScrollButtonProps) => {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();

  const handleScrollToBottom = useCallback(() => {
    void scrollToBottom();
  }, [scrollToBottom]);

  return (
    !isAtBottom && (
      <Button
        aria-label="Scroll to bottom"
        className={cn("absolute bottom-4 left-1/2 -translate-x-1/2", className)}
        onClick={handleScrollToBottom}
        size="icon"
        type="button"
        variant="outline"
        {...props}
      >
        <ArrowDownIcon className="size-4" />
      </Button>
    )
  );
};

const getMessageText = (message: UIMessage) =>
  message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("");

export type ConversationDownloadProps = Omit<
  ComponentProps<typeof Button>,
  "onClick"
> & {
  messages: UIMessage[];
  filename?: string;
  formatMessage?: (message: UIMessage, index: number) => string;
};

const defaultFormatMessage = (message: UIMessage) => {
  const roleLabel =
    message.role.charAt(0).toUpperCase() + message.role.slice(1);

  return `**${roleLabel}:** ${getMessageText(message)}`;
};

const messagesToMarkdown = (
  messages: UIMessage[],
  formatMessage: (
    message: UIMessage,
    index: number
  ) => string = defaultFormatMessage
) => messages.map((msg, i) => formatMessage(msg, i)).join("\n\n");

export const ConversationDownload = ({
  messages,
  filename = "conversation.md",
  formatMessage = defaultFormatMessage,
  className,
  children,
  ...props
}: ConversationDownloadProps) => {
  const handleDownload = useCallback(() => {
    const markdown = messagesToMarkdown(messages, formatMessage);
    const blob = new Blob([markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }, [messages, filename, formatMessage]);

  return (
    <Button
      aria-label="Download conversation"
      className={cn("absolute top-4 right-4", className)}
      onClick={handleDownload}
      size="icon"
      type="button"
      variant="outline"
      {...props}
    >
      {children ?? <DownloadIcon className="size-4" />}
    </Button>
  );
};
