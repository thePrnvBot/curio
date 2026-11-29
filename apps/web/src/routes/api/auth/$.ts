import { createFileRoute } from "@tanstack/react-router";

import { auth } from "../../../services";
import { withSecurityHeaders } from "../../../utils/security-headers";

/**
 * Every auth response goes out with the shared security headers. The CSP on
 * JSON bodies is inert, but redirects (the reset-password callback hands the
 * browser back to the app) and cookies still benefit from the
 * frame/origin/referrer hardening every other API route applies.
 */
async function authHandler(request: Request): Promise<Response> {
  return withSecurityHeaders(await auth.handler(request));
}

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => authHandler(request),
      POST: ({ request }) => authHandler(request),
    },
  },
});
