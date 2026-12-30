import { createFileRoute, redirect } from "@tanstack/react-router";

import { createRouteHead } from "@/utils/route-head";

/** Legacy path kept working: the page was always settings, not a dashboard. */
export const Route = createFileRoute("/_auth/dashboard")({
  beforeLoad: () => {
    // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router redirects are thrown as control flow
    throw redirect({ to: "/settings" });
  },
  head: createRouteHead({
    description: "Your dashboard was folded into Settings.",
    title: "Dashboard",
  }),
});
