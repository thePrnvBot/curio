import { Effect } from "effect";
import { z } from "zod";

import type { CurioRuntime } from "../composition/runtime";
import { createSlidingWindowLimiter } from "../infrastructure/rate-limiter";
import { ChatStore } from "../services/chat-store";
import {
  publicProcedure,
  respondInternalError,
  respondNotFound,
  router,
  enforceRateLimit,
} from "./trpc";

const chatIdInputSchema = z.object({
  chatId: z.string().min(1).max(64),
});

const chatsErrorMapping = Effect.catchTags({
  ChatNotFound: respondNotFound,
  ChatOperationFailed: respondInternalError,
});

const chatMutationLimiter = createSlidingWindowLimiter({
  limit: 30,
  windowMs: 60_000,
});

export function createChatsRouter(runtime: CurioRuntime) {
  return router({
    get: publicProcedure.input(chatIdInputSchema).query(async ({ input }) =>
      await runtime.runPromise(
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
      await runtime.runPromise(
        Effect.gen(function* list() {
          const chatStore = yield* ChatStore;
          const chats = yield* chatStore.listChats();

          return [...chats];
        }).pipe(chatsErrorMapping)
      )
    ),

    remove: publicProcedure
      .input(chatIdInputSchema)
      .mutation(async ({ input }) => {
        enforceRateLimit(chatMutationLimiter("local"));

        await runtime.runPromise(
          Effect.gen(function* remove() {
            const chatStore = yield* ChatStore;

            yield* chatStore.deleteChat(input.chatId);
          }).pipe(chatsErrorMapping)
        );
      }),
  });
}
