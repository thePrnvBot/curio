import type { Database } from "@curio/db";
import { chat, chatMessage } from "@curio/db/schema/chat";
import type { UIMessage } from "ai";
import { and, asc, desc, eq } from "drizzle-orm";
import { Effect, Option, Predicate } from "effect";

import type {
  ChatDetail,
  ChatMessageRecord,
  ChatSummary,
  StoredConversationMessages,
} from "../domain/chat";
import {
  ChatNotFound,
  ChatOperationFailed,
  normalizeChatRole,
} from "../domain/chat";
import type { ChatStoreContract } from "../services/chat-store";
import { withStoreError } from "./store-errors";

interface ChatRow {
  readonly id: string;
  readonly title: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Chat ownership conflicts must keep their 404 answer, not flatten into a
 * generic operation failure. */
const isChatStorePreservedFailure = (cause: unknown): cause is ChatNotFound =>
  Predicate.isTagged(cause, "ChatNotFound");

const withChatError = (operation: string) =>
  withStoreError({
    errorConstructor: ChatOperationFailed,
    operation,
  });

/** Used where a lookup failure is raised INSIDE the wrapped effect; methods
 * that add the failure after the wrapper (flatMap) keep the plain helper. */
const withChatLookupError = (operation: string) =>
  withStoreError({
    errorConstructor: ChatOperationFailed,
    isPreservedFailure: isChatStorePreservedFailure,
    operation,
  });

/**
 * Personal-app scale: these reads feed sidebar lists, not analytics, so a
 * hard ceiling keeps a runaway account from paging unbounded rows.
 * Transcript reads stay complete by design.
 */
const CHAT_LIST_LIMIT = 200;

function rowToChatSummary(row: ChatRow): ChatSummary {
  return {
    createdAt: row.createdAt.toISOString(),
    id: row.id,
    title: row.title,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function createDrizzleChatStore(database: Database): ChatStoreContract {
  const requireChatRow = (chatId: string, userId: string) =>
    withChatError("requireChatRow")(
      Effect.tryPromise(() =>
        database
          .select({
            id: chat.id,
            title: chat.title,
            createdAt: chat.createdAt,
            updatedAt: chat.updatedAt,
          })
          .from(chat)
          .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
          .limit(1)
      )
    ).pipe(
      Effect.flatMap((rows) =>
        Option.fromNullishOr(rows.at(0)).pipe(
          Option.match({
            onNone: () => Effect.fail(new ChatNotFound({ chatId })),
            onSome: Effect.succeed,
          })
        )
      )
    );

  const listMessageRecordsFor = (chatId: string) =>
    withChatError("listMessageRecords")(
      Effect.tryPromise(() =>
        database
          .select({
            id: chatMessage.id,
            role: chatMessage.role,
            parts: chatMessage.parts,
            createdAt: chatMessage.createdAt,
          })
          .from(chatMessage)
          .where(eq(chatMessage.chatId, chatId))
          // seq is the transcript order; createdAt and id only break ties
          // for rows written before seq existed.
          .orderBy(
            asc(chatMessage.seq),
            asc(chatMessage.createdAt),
            asc(chatMessage.id)
          )
      )
    ).pipe(
      Effect.map((rows): ChatMessageRecord[] =>
        rows.map((row) => ({
          createdAt: row.createdAt.toISOString(),
          id: row.id,
          parts: row.parts,
          role: normalizeChatRole(row.role),
        }))
      )
    );

  return {
    appendMessage: (chatId, userId, message) =>
      withChatLookupError("appendMessage")(
        Effect.gen(function* appendRecoveredMessage() {
          const ownedChat = yield* Effect.tryPromise(() =>
            database.transaction(async (transactionDatabase) => {
              // Serializes transcript writes for this chat. Recovery can then
              // allocate the next seq without deleting or overwriting a newer
              // user turn admitted by another request.
              const ownedChatRows = await transactionDatabase
                .select({ id: chat.id })
                .from(chat)
                .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
                .limit(1)
                .for("update");
              if (ownedChatRows.at(0) === undefined) {
                return false;
              }
              const highestRows = await transactionDatabase
                .select({ seq: chatMessage.seq })
                .from(chatMessage)
                .where(eq(chatMessage.chatId, chatId))
                .orderBy(desc(chatMessage.seq))
                .limit(1);
              await transactionDatabase
                .insert(chatMessage)
                .values({
                  chatId,
                  id: message.id,
                  parts: message.parts,
                  role: message.role,
                  seq: (highestRows.at(0)?.seq ?? -1) + 1,
                })
                .onConflictDoNothing({ target: chatMessage.id });
              return true;
            })
          );
          if (!ownedChat) {
            return yield* Effect.fail(new ChatNotFound({ chatId }));
          }
        })
      ),

    listChats: (userId) =>
      withChatError("listChats")(
        Effect.tryPromise(() =>
          database
            .select({
              id: chat.id,
              title: chat.title,
              createdAt: chat.createdAt,
              updatedAt: chat.updatedAt,
            })
            .from(chat)
            .where(eq(chat.userId, userId))
            .orderBy(desc(chat.updatedAt))
            .limit(CHAT_LIST_LIMIT)
        )
      ).pipe(Effect.map((rows) => rows.map(rowToChatSummary))),

    getChat: (chatId, userId) =>
      requireChatRow(chatId, userId).pipe(
        Effect.flatMap((row) =>
          listMessageRecordsFor(chatId).pipe(
            Effect.map((messages): ChatDetail => ({
              messages,
              summary: rowToChatSummary(row),
            }))
          )
        )
      ),

    deleteChat: (chatId, userId) =>
      withChatError("deleteChat")(
        Effect.tryPromise(() =>
          database
            .delete(chat)
            .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
            .returning({ id: chat.id })
        )
      ).pipe(
        Effect.flatMap((rows) =>
          rows.length === 0
            ? Effect.fail(new ChatNotFound({ chatId }))
            : Effect.void
        )
      ),

    ensureChatForUser: (chatId, userId) =>
      withChatLookupError("ensureChatForUser")(
        Effect.gen(function* ensureChat() {
          const insertedRows = yield* Effect.tryPromise(() =>
            database
              .insert(chat)
              .values({ id: chatId, userId })
              .onConflictDoNothing({ target: chat.id })
              .returning({ id: chat.id })
          );
          if (insertedRows.at(0) !== undefined) {
            return;
          }
          // The id already exists: it must belong to this user, otherwise a
          // guessed id would silently attach work to someone else's chat.
          const existingRows = yield* Effect.tryPromise(() =>
            database
              .select({ userId: chat.userId })
              .from(chat)
              .where(eq(chat.id, chatId))
              .limit(1)
          );
          const existingRow = existingRows.at(0);
          if (existingRow === undefined || existingRow.userId !== userId) {
            return yield* Effect.fail(new ChatNotFound({ chatId }));
          }
        })
      ),

    setMessageTitle: (chatId, userId, title) =>
      withChatError("setMessageTitle")(
        Effect.tryPromise(() =>
          database
            .update(chat)
            .set({ title })
            .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
        )
      ).pipe(Effect.asVoid),

    replaceMessages: (
      { chatId, messages }: StoredConversationMessages,
      userId
    ) =>
      withChatLookupError("replaceMessages")(
        Effect.gen(function* replaceTranscript() {
          const replaced = yield* Effect.tryPromise(() =>
            database.transaction(async (transactionDatabase) => {
              // Uses the same per-chat lock as appendMessage, so a recovered
              // partial and a normal turn cannot rewrite each other's work.
              const ownedChatRows = await transactionDatabase
                .select({ id: chat.id })
                .from(chat)
                .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
                .limit(1)
                .for("update");
              if (ownedChatRows.at(0) === undefined) {
                return false;
              }
              await transactionDatabase
                .delete(chatMessage)
                .where(eq(chatMessage.chatId, chatId));
              if (messages.length > 0) {
                // seq is the message index (0-based): timestamps cannot
                // order a transcript rewritten in one statement.
                await transactionDatabase.insert(chatMessage).values(
                  messages.map(
                    (
                      message: Pick<UIMessage, "id" | "role" | "parts">,
                      index
                    ) => ({
                      chatId,
                      id: message.id,
                      parts: message.parts,
                      role: message.role,
                      seq: index,
                    })
                  )
                );
              }
              return true;
            })
          );
          if (!replaced) {
            return yield* Effect.fail(new ChatNotFound({ chatId }));
          }
        })
      ),

    listMessageRecords: (chatId, userId) =>
      requireChatRow(chatId, userId).pipe(
        Effect.flatMap(() => listMessageRecordsFor(chatId))
      ),
  };
}
