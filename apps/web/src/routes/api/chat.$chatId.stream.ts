import { resumeChatStreamResponse } from "@curio/api/composition/durable-chat";
import { createFileRoute } from "@tanstack/react-router";

import { curioRuntime } from "../../services";
import { checkRateLimit, rateLimitResponse } from "../../utils/rate-limit";
import { withSecurityHeaders } from "../../utils/security-headers";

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
        params,
      }: {
        request: Request;
        params: { chatId: string };
      }) => {
        const rateLimit = checkRateLimit("stream", {
          limit: 20,
          windowMs: 60_000,
        });

        if (!rateLimit.allowed) {
          return rateLimitResponse(
            rateLimit.headers,
            "Too many reconnects too quickly"
          );
        }

        const response = await curioRuntime.runPromise(
          resumeChatStreamResponse({
            chatId: params.chatId,
          })
        );

        return withSecurityHeaders(response);
      },
    },
  },
});
