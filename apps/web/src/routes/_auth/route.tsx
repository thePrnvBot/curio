import { useQueryClient } from "@tanstack/react-query";
import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { lazy, Suspense, useEffect } from "react";

import { AppPageSkeleton } from "@/components/page-skeletons";
import { getUser } from "@/functions/get-user";
import { subscribeToChatFinish } from "@/utils/chat-runtime";
import { createRouteHead } from "@/utils/route-head";
import { useTRPC } from "@/utils/trpc";

const VoiceBackgroundService = lazy(() =>
  import("@/components/voice-background-service").then((module) => ({
    default: module.VoiceBackgroundService,
  }))
);

export const Route = createFileRoute("/_auth")({
  component: AuthLayout,
  // Fallback head for authenticated pages: a route with its own head
  // (every content route has one) overrides this title and description.
  head: createRouteHead({
    description:
      "Your chats, courses and progress in Curio — pick up where you left off.",
    title: "",
  }),
  // The session check gates every authenticated page; keep the shell filled
  // while it resolves instead of a blank frame.
  pendingComponent: () => <AppPageSkeleton />,
  beforeLoad: async ({ location }) => {
    const session = await getUser();
    if (!session) {
      // Deep links survive the sign-in detour: the destination rides the
      // login search params and the login page follows it afterwards.
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    return { session };
  },
  loader: ({ context, location }) => {
    if (!context.session) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
  },
});

function AuthLayout() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  // A durable run can finish while its chat page is unmounted, or while the
  // user is browsing courses. Refreshing from the auth layout keeps every
  // consumer (sidebar, titles, course fill, badges) current regardless of
  // which page is watching.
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
