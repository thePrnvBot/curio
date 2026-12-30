import { useQueryClient } from "@tanstack/react-query";
import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { lazy, Suspense, useEffect } from "react";

import { AppPageSkeleton } from "@/components/page-skeletons";
import { getUser } from "@/functions/get-user";
import { subscribeToChatFinish } from "@/utils/chat-runtime";
import { createRouteHead } from "@/utils/route-head";
import { useTRPC } from "@/utils/trpc";

const VoiceBackgroundService = lazy(async () => {
  const module = await import("@/components/voice-background-service");

  return { default: module.VoiceBackgroundService };
});

export const Route = createFileRoute("/_auth")({
  beforeLoad: async ({ location }) => {
    const session = await getUser();

    if (session === null) {
      // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router redirects are thrown as control flow
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }

    return { session };
  },
  loader: ({ context, location }) => {
    if (context.session === null) {
      // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router redirects are thrown as control flow
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
  },
  component: AuthLayout,
  head: createRouteHead({
    description:
      "Your chats, courses and progress in Curio — pick up where you left off.",
    title: "",
  }),
  pendingComponent: () => <AppPageSkeleton />,
});

function AuthLayout() {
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
