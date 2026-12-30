import { useSyncExternalStore, useEffect, useRef } from "react";

import { RabbitHoleWindow } from "@/components/rabbit-hole/rabbit-hole-window";
import { fetchActiveRabbitHoleSessionId } from "@/utils/rabbit-hole-client";
import {
  closeRabbitHole,
  getOpenRabbitHole,
  openRabbitHole,
  subscribeToRabbitHole,
} from "@/utils/rabbit-hole-ui";

/**
 * Mounted once per conversation. Owns whichever Rabbit Hole is open and gives
 * the window access to the chat's send function, so the wrap-up can hand the
 * digest back to the Director as a normal turn.
 */
export function RabbitHoleHost({
  chatId,
  onSendPrompt,
}: {
  chatId: string;
  onSendPrompt: (prompt: string) => void;
}) {
  const openSessionId = useSyncExternalStore(
    subscribeToRabbitHole,
    getOpenRabbitHole,
    () => null
  );

  const reattachAttemptedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    async function reattach() {
      try {
        const sessionId = await fetchActiveRabbitHoleSessionId(chatId);

        if (!cancelled && sessionId !== null) {
          openRabbitHole(sessionId);
        }
      } catch (error: unknown) {
        console.warn("Rabbit Hole reattach check failed", error);
      }
    }

    if (!reattachAttemptedRef.current && openSessionId === null) {
      reattachAttemptedRef.current = true;
      void reattach();
    }

    return () => {
      cancelled = true;
    };
  }, [chatId, openSessionId]);

  if (openSessionId === null) {
    return null;
  }

  return (
    <RabbitHoleWindow
      key={openSessionId}
      onClose={closeRabbitHole}
      onSendPrompt={onSendPrompt}
      sessionId={openSessionId}
    />
  );
}
