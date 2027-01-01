import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { isTRPCClientError } from "@trpc/client";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import {
  forgetDeletedChat,
  isViewingChat,
  requestNewChat,
  startEmptyChat,
} from "@/utils/chat-runtime";
import { useTRPC, useTRPCClient } from "@/utils/trpc";

const notFoundErrorSchema = z.object({ data: z.object({ code: z.string() }) });

export function useChatDeletion(
  chats: readonly { readonly id: string; readonly title: string }[],
  onDeleted?: () => void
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
    let failureMessage: string | null = null;

    try {
      await trpcClient.chats.remove.mutate({ chatId });
    } catch (deleteError: unknown) {
      const parsed = isTRPCClientError(deleteError)
        ? notFoundErrorSchema.safeParse(deleteError)
        : null;

      const alreadyDeleted =
        parsed?.success === true && parsed.data.data.code === "NOT_FOUND";

      if (!alreadyDeleted) {
        failureMessage =
          deleteError instanceof Error && deleteError.message.length > 0
            ? deleteError.message
            : "The chat could not be deleted. Try again.";
      }
    }

    setIsDeletingChat(false);
    setPendingDeleteChatId(null);

    if (failureMessage !== null) {
      toast.error(failureMessage);

      return;
    }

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
    onDeleted?.();
  }

  const deleteTargetTitle =
    chats.find((chat) => chat.id === pendingDeleteChatId)?.title ?? null;

  function cancelDelete() {
    setPendingDeleteChatId(null);
  }

  function confirmDelete() {
    const chatId = pendingDeleteChatId;

    if (chatId !== null && !isDeletingChat) {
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
