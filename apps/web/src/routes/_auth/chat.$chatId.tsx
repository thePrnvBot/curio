import { createFileRoute, redirect } from "@tanstack/react-router";
import { isTRPCClientError } from "@trpc/client";
import { z } from "zod";

import Chat, { ChatSkeleton } from "@/components/chat";
import { forgetDeletedChat, startEmptyChat } from "@/utils/chat-runtime";
import { createRouteHead } from "@/utils/route-head";

export const Route = createFileRoute("/_auth/chat/$chatId")({
  loader: async ({ context, params }) => {
    const queryOptions = context.trpc.chats.get.queryOptions({
      chatId: params.chatId,
    });

    try {
      const chatDetail = await context.queryClient.query(queryOptions);

      return { chatDetail };
    } catch (error) {
      const errorPayload = isTRPCClientError(error)
        ? z
            .object({ data: z.object({ code: z.string() }) })
            .safeParse(error)
        : null;

      if (
        errorPayload?.success === true &&
        errorPayload.data.data.code === "NOT_FOUND"
      ) {
        forgetDeletedChat(params.chatId);
        startEmptyChat();
        // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router redirects are thrown as control flow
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
