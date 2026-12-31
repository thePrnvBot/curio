import { findActiveRabbitHoleForChat } from "@curio/api/infrastructure/rabbit-hole/sessions";
import { createFileRoute } from "@tanstack/react-router";

import { rabbitHoleJson } from "../../utils/rabbit-hole-routes";

/**
 * Reattach hint: lets a reloaded chat reopen the Rabbit Hole that is still
 * running for it instead of leaving an orphaned browser invisible.
 */
export const Route = createFileRoute("/api/rabbit-hole/active")({
  server: {
    handlers: {
      GET: ({ request }: { request: Request }) => {
        const chatId = new URL(request.url).searchParams.get("chatId") ?? "";

        if (chatId === "") {
          return rabbitHoleJson({ sessionId: null });
        }

        const active = findActiveRabbitHoleForChat(chatId);

        return rabbitHoleJson({ sessionId: active?.browser.id ?? null });
      },
    },
  },
});
