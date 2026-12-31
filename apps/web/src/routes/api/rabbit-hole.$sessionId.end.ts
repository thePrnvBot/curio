import { RABBIT_HOLE_DIGEST_PROMPT_VERSION } from "@curio/api/domain/prompt-versions";
import { endRabbitHoleSession } from "@curio/api/server";
import { createFileRoute } from "@tanstack/react-router";

import { logger } from "../../utils/logger";
import {
  rabbitHoleJson,
  resolveRabbitHoleSession,
  summarizeRabbitHoleDigest,
} from "../../utils/rabbit-hole-routes";

/**
 * Ends the session: stops the browser, freezes the deterministic digest and
 * optionally polishes it with the learner's model. The raw trail stays in
 * memory only until the wrap-up is discarded (or the purge timer fires).
 */
export const Route = createFileRoute("/api/rabbit-hole/$sessionId/end")({
  server: {
    handlers: {
      POST: async ({ params }: { params: { sessionId: string } }) => {
        const auth = resolveRabbitHoleSession(params.sessionId);

        if (!auth.ok) {
          return auth.response;
        }

        const digest = endRabbitHoleSession(params.sessionId);

        if (digest === null) {
          return rabbitHoleJson(
            { error: "The session could not be digested" },
            { status: 404 }
          );
        }

        let text = auth.session.enhancedDigest;

        if (text === null) {
          try {
            text = await summarizeRabbitHoleDigest({
              chatId: auth.session.chatId,
              deterministic: digest.digest,
            });
          } catch (error: unknown) {
            logger.warn("Rabbit Hole digest enhancement failed", error);
            text = digest.digest;
          }

          auth.session.enhancedDigest = text;
        }

        return rabbitHoleJson({
          digest: text,
          digestPromptVersion: RABBIT_HOLE_DIGEST_PROMPT_VERSION,
          pages: digest.pages,
          sourceDigest: digest.digest,
          stats: digest.stats,
          state: auth.session.browser.getState(),
          topic: digest.topic,
        });
      },
    },
  },
});
