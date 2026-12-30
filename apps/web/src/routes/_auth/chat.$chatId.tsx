import { createFileRoute, redirect } from "@tanstack/react-router";
import { isTRPCClientError } from "@trpc/client";

import Chat, { ChatSkeleton } from "@/components/chat";
import { forgetDeletedChat, startEmptyChat } from "@/utils/chat-runtime";
import { createRouteHead } from "@/utils/route-head";

export const Route = createFileRoute("/_auth/chat/$chatId")({
  loader: async ({ context, params }) => {
    const queryOptions = context.trpc.chats.get.queryOptions({
      chatId: params.chatId,
    });
    try {
      const chatDetail =
        await context.queryClient.ensureQueryData(queryOptions);
      return { chatDetail };
    } catch (error) {
      // The loader runs through the tRPC client on both the server and the
      // browser, so a missing chat surfaces as a client error, not the server
      // `TRPCError` class.
      if (isTRPCClientError(error) && error.data?.code === "NOT_FOUND") {
        forgetDeletedChat(params.chatId);
        startEmptyChat();
        throw redirect({ to: "/chat" });
      }
      throw error;
    }
  },
  head: ({ loaderData }) =>
    createRouteHead({
      title: loaderData
        ? `Chat — ${loaderData.chatDetail.summary.title}`
        : "Chat",
      description: "Continue this conversation with the Curio Director.",
    })(),
  component: ExistingChatRoute,
  pendingComponent: ChatSkeleton,
});

function ExistingChatRoute() {
  const { chatDetail } = Route.useLoaderData();

  return (
    <Chat
      key={chatDetail.summary.id}
      chatId={chatDetail.summary.id}
      persistedMessages={chatDetail.messages}
    />
  );
}
