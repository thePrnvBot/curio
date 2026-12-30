import { Effect } from "effect";
import { z } from "zod";

import type { CurioRuntime } from "../composition/runtime";
import { createSlidingWindowLimiter } from "../infrastructure/rate-limiter";
import { ChatStore } from "../services/chat-store";
import {
  protectedProcedure,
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
    get: protectedProcedure.input(chatIdInputSchema).query(async ({ ctx, input }) =>
      await runtime.runPromise(
        Effect.gen(function* get() {
          const chatStore = yield* ChatStore;

          const detail = yield* chatStore.getChat(
            input.chatId,
            ctx.session.user.id
          );

          return {
            messages: [...detail.messages],
            summary: detail.summary,
          };
        }).pipe(chatsErrorMapping)
      )
    ),

    list: protectedProcedure.query(async ({ ctx }) =>
      await runtime.runPromise(
        Effect.gen(function* list() {
          const chatStore = yield* ChatStore;
          const chats = yield* chatStore.listChats(ctx.session.user.id);

          return [...chats];
        }).pipe(chatsErrorMapping)
      )
    ),

    remove: protectedProcedure
      .input(chatIdInputSchema)
      .mutation(async ({ ctx, input }) => {
        enforceRateLimit(chatMutationLimiter(ctx.session.user.id));

        await runtime.runPromise(
          Effect.gen(function* remove() {
            const chatStore = yield* ChatStore;

            yield* chatStore.deleteChat(input.chatId, ctx.session.user.id);
          }).pipe(chatsErrorMapping)
        );
      }),
  });
}
