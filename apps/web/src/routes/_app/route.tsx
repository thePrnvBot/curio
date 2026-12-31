import { useQueryClient } from "@tanstack/react-query";
import { Outlet, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect } from "react";

import { AppPageSkeleton } from "@/components/page-skeletons";
import { subscribeToChatFinish } from "@/utils/chat-runtime";
import { createRouteHead } from "@/utils/route-head";
import { useTRPC } from "@/utils/trpc";

const VoiceBackgroundService = lazy(async () => {
  const module = await import("@/components/voice-background-service");

  return { default: module.VoiceBackgroundService };
});

export const Route = createFileRoute("/_app")({
  component: AppLayout,
  head: createRouteHead({
    description:
      "Your chats, courses and progress in Curio — pick up where you left off.",
    title: "",
  }),
  pendingComponent: () => <AppPageSkeleton />,
});

function AppLayout() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  useEffect(
    () =>
      subscribeToChatFinish((finishedChatId) => {
        void queryClient.invalidateQueries({
          queryKey: trpc.chats.list.queryKey(),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.chats.get.queryKey({ chatId: finishedChatId }),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.chats.usage.queryKey({ chatId: finishedChatId }),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.courses.pathKey(),
        });
      }),
    [queryClient, trpc]
  );

  return (
    <>
      <Suspense fallback={null}>
        <VoiceBackgroundService />
      </Suspense>
      <Outlet />
    </>
  );
}
