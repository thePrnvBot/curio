import { Effect } from "effect";
import { z } from "zod";

import type { CurioRuntime } from "../composition/runtime";
import { ChatIdSchema } from "../domain/ids";
import { ChatStore } from "../services/chat-store";
import { ModelUsageStore } from "../services/model-usage-store";
import { createMutationLimiter } from "./rate-limits";
import {
  createEffectRunner,
  enforceRateLimit,
  publicProcedure,
  respondInternalError,
  respondNotFound,
  router,
} from "./trpc";

const chatIdInputSchema = z.object({
  chatId: ChatIdSchema,
});

const chatsErrorMapping = Effect.catchTags({
  ChatNotFound: respondNotFound,
  ChatOperationFailed: respondInternalError,
  ModelUsageOperationFailed: respondInternalError,
});

const chatMutationLimiter = createMutationLimiter();

export function createChatsRouter(runtime: CurioRuntime) {
  const run = createEffectRunner(runtime);

  return router({
    get: publicProcedure.input(chatIdInputSchema).query(async ({ input }) =>
      await run(
        Effect.gen(function* get() {
          const chatStore = yield* ChatStore;

          const detail = yield* chatStore.getChat(input.chatId);

          return {
            messages: [...detail.messages],
            summary: detail.summary,
          };
        }).pipe(chatsErrorMapping)
      )
    ),

    list: publicProcedure.query(async () =>
      await run(
        Effect.gen(function* list() {
          const chatStore = yield* ChatStore;
          const chats = yield* chatStore.listChats();

          return [...chats];
        }).pipe(chatsErrorMapping)
      )
    ),

    usage: publicProcedure.input(chatIdInputSchema).query(async ({ input }) =>
      await run(
        Effect.gen(function* getUsage() {
          const usageStore = yield* ModelUsageStore;

          return yield* usageStore.getUsage(input.chatId);
        }).pipe(chatsErrorMapping)
      )
    ),

    remove: publicProcedure
      .input(chatIdInputSchema)
      .mutation(async ({ input }) => {
        enforceRateLimit(chatMutationLimiter("local"));

        await run(
          Effect.gen(function* remove() {
            const chatStore = yield* ChatStore;

            yield* chatStore.deleteChat(input.chatId);
          }).pipe(chatsErrorMapping)
        );
      }),
  });
}
