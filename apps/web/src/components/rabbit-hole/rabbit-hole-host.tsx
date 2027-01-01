import { lazy, Suspense, useEffect, useId, useSyncExternalStore } from "react";

import { fetchActiveRabbitHoleSessionId } from "@/utils/rabbit-hole-client";
import {
  closeRabbitHole,
  getOpenRabbitHole,
  openRabbitHole,
  subscribeToRabbitHole,
} from "@/utils/rabbit-hole-ui";

const RabbitHoleWindow = lazy(async () => {
  const module = await import("@/components/rabbit-hole/rabbit-hole-window");

  return { default: module.RabbitHoleWindow };
});

let activeHostKey: string | null = null;
const hostListeners = new Set<() => void>();

function emitHostChange() {
  for (const listener of hostListeners) {
    listener();
  }
}

function setActiveHostKey(nextHostKey: string | null) {
  if (activeHostKey === nextHostKey) {
    return;
  }

  activeHostKey = nextHostKey;
  emitHostChange();
}

function subscribeToActiveHost(listener: () => void) {
  hostListeners.add(listener);

  return () => {
    hostListeners.delete(listener);
  };
}

function getActiveHostSnapshot() {
  return activeHostKey;
}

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

  const activeHost = useSyncExternalStore(
    subscribeToActiveHost,
    getActiveHostSnapshot,
    () => null
  );

  const hostId = useId();
  const hostKey = `${hostId}:${chatId}`;

  useEffect(() => {
    let cancelled = false;

    setActiveHostKey(hostKey);
    closeRabbitHole();

    async function reattach() {
      try {
        const sessionId = await fetchActiveRabbitHoleSessionId(chatId);

        if (!cancelled && activeHostKey === hostKey && sessionId !== null) {
          openRabbitHole(sessionId);
        }
      } catch (error: unknown) {
        console.warn("Rabbit Hole reattach check failed", error);
      }
    }

    void reattach();

    return () => {
      cancelled = true;

      if (activeHostKey === hostKey) {
        setActiveHostKey(null);
        closeRabbitHole();
      }
    };
  }, [chatId, hostKey]);

  if (activeHost !== hostKey || openSessionId === null) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <RabbitHoleWindow
        key={openSessionId}
        onClose={closeRabbitHole}
        onSendPrompt={onSendPrompt}
        sessionId={openSessionId}
      />
    </Suspense>
  );
}
