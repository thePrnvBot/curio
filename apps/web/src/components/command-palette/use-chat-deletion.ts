import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import {
  forgetDeletedChat,
  isViewingChat,
  requestNewChat,
  startEmptyChat,
} from "@/utils/chat-runtime";
import { useTRPC, useTRPCClient } from "@/utils/trpc";

export function useChatDeletion(
  chats: readonly { readonly id: string; readonly title: string }[]
) {
  const trpc = useTRPC();
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [pendingDeleteChatId, setPendingDeleteChatId] = useState<string | null>(
    null
  );

  const [isDeletingChat, setIsDeletingChat] = useState(false);

  async function deleteChat(chatId: string) {
    setIsDeletingChat(true);

    try {
      await trpcClient.chats.remove.mutate({ chatId });
    } catch (deleteError: unknown) {
      setIsDeletingChat(false);
      setPendingDeleteChatId(null);
      toast.error(
        deleteError instanceof Error
          ? deleteError.message
          : "The chat could not be deleted. Try again."
      );

      return;
    }

    setIsDeletingChat(false);
    setPendingDeleteChatId(null);
    void queryClient.invalidateQueries({
      queryKey: trpc.chats.list.queryKey(),
    });
    const wasViewing = isViewingChat(chatId);

    const onUnsavedChatRoute =
      typeof window !== "undefined" && window.location.pathname === "/chat";

    forgetDeletedChat(chatId);

    if (wasViewing) {
      if (onUnsavedChatRoute) {
        requestNewChat();
      } else {
        startEmptyChat();
        void navigate({ to: "/chat" });
      }
    }

    toast.success("Chat deleted");
  }

  const deleteTargetTitle =
    chats.find((chat) => chat.id === pendingDeleteChatId)?.title ?? null;

  function cancelDelete() {
    setPendingDeleteChatId(null);
  }

  function confirmDelete() {
    const chatId = pendingDeleteChatId;

    if (chatId !== null) {
      void deleteChat(chatId);
    }
  }

  function requestDeleteChat(chatId: string) {
    setPendingDeleteChatId(chatId);
  }

  return {
    cancelDelete,
    confirmDelete,
    deleteTargetTitle,
    isDeletingChat,
    pendingDeleteChatId,
    requestDeleteChat,
  };
}
