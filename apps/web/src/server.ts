import {
  createServerEntry,
  createStartHandler,
  defaultStreamHandler,
} from "@tanstack/react-start/server";

import { recoverStaleRunsOnBoot } from "./services";
import { withCrossOriginIsolationHeaders } from "./utils/security-headers";

void recoverStaleRunsOnBoot();

const handleRequest = createStartHandler(defaultStreamHandler);

function isApiRequest(request: Request) {
  try {
    return new URL(request.url).pathname.startsWith("/api/");
  } catch {
    return false;
  }
}

export default createServerEntry({
  fetch: async (request, requestOpts) => {
    const response = await handleRequest(request, requestOpts);

    return isApiRequest(request)
      ? response
      : withCrossOriginIsolationHeaders(
          response,
          request.headers.get("user-agent")
        );
  },
});
