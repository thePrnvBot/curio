import { Button } from "@curio/ui/components/button";
import type { UIMessage } from "ai";
import { useEffect, useRef, useState } from "react";

import { logger } from "@/utils/logger";
import { restoreUIMessages } from "@/utils/ui-messages";

export interface PersistedChatMessageRecord {
  readonly id: string;
  readonly role: string;
  readonly parts: unknown;
}

type RestoredMessagesState =
  | { readonly status: "restoring" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly messages: UIMessage[] };

export function useRestoredMessages(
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

export function ChatHistoryError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex size-full items-center justify-center p-6">
      <div
        className="surface-card w-full max-w-sm p-6 text-center"
        role="alert"
      >
        <h1 className="text-lg font-medium tracking-tight">
          Couldn’t load this conversation
        </h1>
        <p className="text-muted-foreground mt-2 text-sm leading-6">
          Your saved messages have not been replaced. Retry to restore the
          transcript before continuing.
        </p>
        <Button className="mt-5" onClick={onRetry}>
          Retry loading history
        </Button>
      </div>
    </div>
  );
}
