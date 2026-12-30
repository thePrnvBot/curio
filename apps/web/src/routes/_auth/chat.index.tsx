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
  const [newChatId, setNewChatId] = useState(() => getUnsavedChatId());

  const [landingSeed, setLandingSeed] = useState<{
    chatId: string;
    text: string;
  } | null>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const prompt = consumePendingLandingPrompt();

      if (prompt !== null) {
        setLandingSeed({ chatId: getUnsavedChatId(), text: prompt });
      }
    });

    return () =>{  cancelAnimationFrame(frame); };
  }, []);

  useEffect(
    () =>
      subscribeToNewChat(() => {
        setNewChatId(rotateUnsavedChatId());
      }),
    []
  );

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
