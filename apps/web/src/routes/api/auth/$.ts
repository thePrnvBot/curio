import { createFileRoute } from "@tanstack/react-router";

import { auth } from "../../../services";
import { withSecurityHeaders } from "../../../utils/security-headers";

async function authHandler(request: Request) {
  return withSecurityHeaders(await auth.handler(request));
}

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: async ({ request }) => await authHandler(request),
      POST: async ({ request }) => await authHandler(request),
    },
  },
});
