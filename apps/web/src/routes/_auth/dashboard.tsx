import { createFileRoute, redirect } from "@tanstack/react-router";

import { createRouteHead } from "@/utils/route-head";

/** Legacy path kept working: the page was always settings, not a dashboard. */
export const Route = createFileRoute("/_auth/dashboard")({
  // Never rendered (the redirect fires first); the head keeps the route
  // honest about where it points for link previews and history entries.
  head: createRouteHead({
    description: "Your dashboard was folded into Settings.",
    title: "Dashboard",
  }),
  beforeLoad: () => {
    throw redirect({ to: "/settings" });
  },
});
