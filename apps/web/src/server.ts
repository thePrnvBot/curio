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

export default createServerEntry({
  fetch: async (request, requestOpts) =>
    withCrossOriginIsolationHeaders(
      await handleRequest(request, requestOpts)
    ),
});
