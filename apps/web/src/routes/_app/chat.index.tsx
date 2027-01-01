import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import Chat, { ChatSkeleton } from "@/components/chat";
import {
  getUnsavedChatId,
  rotateUnsavedChatId,
  subscribeToNewChat,
} from "@/utils/chat-runtime";
import { createRouteHead } from "@/utils/route-head";

export const Route = createFileRoute("/_app/chat/")({
  component: NewChatRoute,
  loader: () => ({
    chatId:
      typeof window === "undefined" ? crypto.randomUUID() : getUnsavedChatId(),
  }),
  head: createRouteHead({
    title: "New chat",
    description: "Start a new conversation with the Curio Director.",
  }),
  pendingComponent: ChatSkeleton,
});

function NewChatRoute() {
  const { chatId: initialChatId } = Route.useLoaderData();

  const [newChatId, setNewChatId] = useState(() =>
    typeof window === "undefined"
      ? initialChatId
      : getUnsavedChatId(initialChatId)
  );

  useEffect(
    () =>
      subscribeToNewChat(() => {
        setNewChatId(rotateUnsavedChatId());
      }),
    []
  );

  return <Chat chatId={newChatId} key={newChatId} />;
}
