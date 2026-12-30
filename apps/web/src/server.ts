import {
  createServerEntry,
  createStartHandler,
  defaultStreamHandler,
} from "@tanstack/react-start/server";

import { withCrossOriginIsolationHeaders } from "./utils/security-headers";

/**
 * Custom Start server entry: wraps every server-rendered response with the
 * COOP/COEP pair that enables cross-origin isolation in production. Without
 * these headers on the HTML document the browser does not expose
 * `SharedArrayBuffer`, so the Kokoro worker silently runs single-threaded
 * WASM. API routes keep their own headers from `withSecurityHeaders`.
 */
const handleRequest = createStartHandler(defaultStreamHandler);

function isApiRequest(request: Request): boolean {
  try {
    return new URL(request.url).pathname.startsWith("/api/");
  } catch {
    return false;
  }
}

export default createServerEntry({
  fetch: async (request, requestOpts) => {
    const response = await handleRequest(request, requestOpts);
    // API routes keep their own headers; proxied Rabbit Hole documents in
    // particular must not inherit Curio's cross-origin isolation policy.
    return isApiRequest(request)
      ? response
      : withCrossOriginIsolationHeaders(response);
  },
});
