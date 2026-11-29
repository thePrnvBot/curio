import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import Chat, { ChatSkeleton } from "@/components/chat";
import { consumePendingLandingPrompt } from "@/utils/chat-drafts";
import {
  getUnsavedChatId,
  rotateUnsavedChatId,
  subscribeToNewChat,
} from "@/utils/chat-runtime";
import { createRouteHead } from "@/utils/route-head";

export const Route = createFileRoute("/_auth/chat/")({
  component: NewChatRoute,
  head: createRouteHead({
    title: "New chat",
    description: "Start a new conversation with the Curio Director.",
  }),
  pendingComponent: ChatSkeleton,
});

function NewChatRoute() {
  // The unsaved conversation keeps one identity across navigation so its
  // draft — and any in-flight stream in the runtime cache — survive route
  // remounts. Only an explicit "New chat" rotates the identity.
  const [newChatId, setNewChatId] = useState(() => getUnsavedChatId());
  const [landingSeed, setLandingSeed] = useState<{
    chatId: string;
    text: string;
  } | null>(null);

  // Landing prompt handoff: the landing page stashes the prompt the visitor
  // typed under the shared localStorage key; the first new-chat mount
  // consumes it exactly once. The rAF callback keeps the state write out
  // of the effect's synchronous body (and is cancelled before it fires on
  // a StrictMode double pass, so the key is consumed only once).
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const prompt = consumePendingLandingPrompt();
      if (prompt !== null) {
        setLandingSeed({ chatId: getUnsavedChatId(), text: prompt });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(
    () =>
      subscribeToNewChat(() => {
        setNewChatId(rotateUnsavedChatId());
      }),
    []
  );

  // The seed belongs to the unsaved identity it arrived on: a later
  // "New chat" starts a genuinely fresh composer.
  const landingPrompt =
    landingSeed !== null && landingSeed.chatId === newChatId
      ? landingSeed.text
      : undefined;

  return (
    <NewChatComponent
      chatId={newChatId}
      key={newChatId}
      landingPrompt={landingPrompt}
    />
  );
}

function NewChatComponent({
  chatId,
  landingPrompt,
}: {
  chatId: string;
  landingPrompt?: string | undefined;
}) {
  return <Chat chatId={chatId} landingPrompt={landingPrompt} />;
}
