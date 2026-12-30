import { createFileRoute } from "@tanstack/react-router";
import { Option } from "effect";

import { curioRuntime } from "../../services";
import { requestSession, unauthorizedResponse } from "../../utils/api-session";
import { resumeChatStreamResponse } from "../../utils/durable-chat";
import { checkRateLimit } from "../../utils/rate-limit";
import { withSecurityHeaders } from "../../utils/security-headers";

function streamRateLimitResponse(headers: Record<string, string>) {
  const resetSeconds = Number(headers["RateLimit-Reset"]);

  const retryAfterSeconds = Number.isFinite(resetSeconds)
    ? Math.max(1, resetSeconds - Math.floor(Date.now() / 1000))
    : null;

  const responseHeaders = new Headers(headers);

  if (retryAfterSeconds !== null) {
    responseHeaders.set("Retry-After", String(retryAfterSeconds));
  }

  return withSecurityHeaders(
    Response.json(
      {
        error:
          retryAfterSeconds === null
            ? "Too many reconnects too quickly — give it a moment, then try again."
            : `Too many reconnects too quickly — try again in ${retryAfterSeconds} second${
                retryAfterSeconds === 1 ? "" : "s"
              }.`,
      },
      {
        status: 429,
        headers: responseHeaders,
      }
    )
  );
}

/**
 * Reconnect endpoint for the durable chat agent. The AI SDK transport calls
 * this when a chat is reopened and it must catch up: the server replays the
 * committed stream of an active run from storage, then tails it until the
 * run settles. 204 means there is nothing to catch up on.
 */
export const Route = createFileRoute("/api/chat/$chatId/stream")({
  server: {
    handlers: {
      GET: async ({
        request,
        params,
      }: {
        request: Request;
        params: { chatId: string };
      }) => {
        const sessionOption = await requestSession(request);

        if (Option.isNone(sessionOption)) {
          return withSecurityHeaders(unauthorizedResponse());
        }

        const session = sessionOption.value;

        const rateLimit = checkRateLimit(`stream:${session.user.id}`, {
          limit: 20,
          windowMs: 60_000,
        });

        if (!rateLimit.allowed) {
          return streamRateLimitResponse(rateLimit.headers);
        }

        return await curioRuntime.runPromise(
          resumeChatStreamResponse({
            chatId: params.chatId,
            userId: session.user.id,
          })
        );
      },
    },
  },
});
