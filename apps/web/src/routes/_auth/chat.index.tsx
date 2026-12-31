import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import Chat, { ChatSkeleton } from "@/components/chat";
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

  useEffect(
    () =>
      subscribeToNewChat(() => {
        setNewChatId(rotateUnsavedChatId());
      }),
    []
  );

  return <Chat chatId={newChatId} key={newChatId} />;
}
