import type { Database } from "@curio/db";
import {
  chat,
  chatMessage,
  chatRun,
  chatRunChunk,
} from "@curio/db/schema/chat";
import { and, asc, desc, eq, gt, lt } from "drizzle-orm";
import { Effect, Option, Predicate } from "effect";
import { z } from "zod";

import { ChatOperationFailed, ChatNotFound } from "../domain/chat";
import { ChatRunInFlight } from "../domain/chat-run-in-flight";
import type {
  ChatRunRecord,
  ChatRunStatus,
  ChatRunStoreContract,
} from "../services/chat-run-store";
import { withStoreError } from "./store-errors";

const CHAT_RUN_STATUSES = [
  "running",
  "done",
  "stopped",
  "error",
  "crashed",
] as const satisfies readonly ChatRunStatus[];

/** DB text is untrusted; an out-of-contract status degrades to `error`
 * instead of leaking the raw string or crashing the run lookup. */
export function decodeRunStatus(status: string) {
  return CHAT_RUN_STATUSES.find((candidate) => candidate === status) ?? "error";
}

const isChatRunPreservedFailure = (
  cause: unknown
): cause is ChatNotFound | ChatRunInFlight =>
  Predicate.isTagged(cause, "ChatNotFound") ||
  Predicate.isTagged(cause, "ChatRunInFlight");

const withChatRunError = (operation: string) =>
  withStoreError({
    errorConstructor: ChatOperationFailed,
    operation,
  });

const withChatRunAdmissionError = (operation: string) =>
  withStoreError({
    errorConstructor: ChatOperationFailed,
    isPreservedFailure: isChatRunPreservedFailure,
    operation,
  });

export function rowToRunRecord(row: {
  readonly id: string;
  readonly chatId: string;
  readonly status: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}) {
  const record: ChatRunRecord = {
    chatId: row.chatId,
    createdAt: row.createdAt.toISOString(),
    id: row.id,
    status: decodeRunStatus(row.status),
    updatedAt: row.updatedAt.toISOString(),
  };

  return record;
}

const RUN_ID_PREFIX = "run";

const causeNodeSchema = z.object({
  cause: z.unknown().optional(),
  extendedCode: z.string().nullable().optional(),
  rawCode: z.number().nullable().optional(),
});

const UNIQUE_CONSTRAINT_RAW_CODES = new Set([1555, 2067]);

/**
 * SQLite reports unique-constraint violations through libSQL's `extendedCode`
 * (and the numeric `rawCode`); drivers and query builders may wrap the
 * original error in a `cause` chain, so the check walks outward from whatever
 * was thrown.
 */
export function isUniqueViolation(cause: unknown) {
  let current: unknown = cause;

  for (let depth = 0; depth < 5; depth += 1) {
    const candidate = causeNodeSchema.safeParse(current);

    if (!candidate.success) {
      return false;
    }

    const { extendedCode, rawCode } = candidate.data;

    if (
      extendedCode === "SQLITE_CONSTRAINT_UNIQUE" ||
      extendedCode === "SQLITE_CONSTRAINT_PRIMARYKEY" ||
      (rawCode !== null &&
        rawCode !== undefined &&
        UNIQUE_CONSTRAINT_RAW_CODES.has(rawCode))
    ) {
      return true;
    }

    current = candidate.data.cause;
  }

  return false;
}

export function createDrizzleChatRunStore(database: Database) {
  const nextSeqByRunId = new Map<string, number>();

  const readHighestSeq = async (runId: string) => {
    const highestRows = await database
      .select({ seq: chatRunChunk.seq })
      .from(chatRunChunk)
      .where(eq(chatRunChunk.runId, runId))
      .orderBy(desc(chatRunChunk.seq))
      .limit(1);

    return highestRows.at(0)?.seq ?? -1;
  };

  return {
    createRun: (chatId, userId) =>
      withChatRunAdmissionError("createRun")(
        Effect.gen(function* admitRun() {
          const ownedChatRows = yield* Effect.tryPromise(() =>
            database
              .select({ id: chat.id })
              .from(chat)
              .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
              .limit(1)
          );

          if (ownedChatRows.at(0) === undefined) {
            return yield* Effect.fail(new ChatNotFound({ chatId }));
          }

          const runId = `${RUN_ID_PREFIX}-${crypto.randomUUID()}`;

          const insertedRows = yield* Effect.tryPromise(() =>
            database
              .insert(chatRun)
              .values({ chatId, id: runId })
              .onConflictDoNothing()
              .returning({ id: chatRun.id })
          );

          if (insertedRows.at(0) === undefined) {
            return yield* Effect.fail(new ChatRunInFlight({ chatId }));
          }

          return runId;
        })
      ),

    appendChunks: (runId, chunks) =>
      withChatRunError("appendChunks")(
        Effect.tryPromise(async () => {
          if (chunks.length === 0) {
            return;
          }

          let startSeq = nextSeqByRunId.get(runId);
          startSeq ??= (await readHighestSeq(runId)) + 1;

          const insertBatch = async (baseSeq: number) => {
            await database.transaction(async (transactionDatabase) => {
              const activeRunRows = await transactionDatabase
                .update(chatRun)
                .set({ updatedAt: new Date() })
                .where(
                  and(eq(chatRun.id, runId), eq(chatRun.status, "running"))
                )
                .returning({ id: chatRun.id });

              if (activeRunRows.at(0) === undefined) {
                throw new Error(
                  "Cannot append chunks to a non-running chat run"
                );
              }

              await transactionDatabase.insert(chatRunChunk).values(
                chunks.map((chunk, offset) => ({
                  chunk,
                  runId,
                  seq: baseSeq + offset,
                }))
              );
            });
          };

          try {
            await insertBatch(startSeq);
          } catch (error: unknown) {
            if (!isUniqueViolation(error)) {
              throw error;
            }

            const recoveredSeq = (await readHighestSeq(runId)) + 1;
            await insertBatch(recoveredSeq);
            startSeq = recoveredSeq;
          }

          nextSeqByRunId.set(runId, startSeq + chunks.length);
        })
      ),

    recoverStaleRun: ({
      chatId,
      id: runId,
      partialMessage,
      stalenessMs,
      userId,
    }) =>
      withChatRunError("recoverStaleRun")(
        Effect.tryPromise(async () => {
          const staleCutoff = new Date(Date.now() - stalenessMs);

          const recovered = await database.transaction(
            async (transactionDatabase) => {
              const ownedChatRows = await transactionDatabase
                .select({ id: chat.id })
                .from(chat)
                .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
                .limit(1);

              if (ownedChatRows.at(0) === undefined) {
                return false;
              }

              const crashedRows = await transactionDatabase
                .update(chatRun)
                .set({ status: "crashed" })
                .where(
                  and(
                    eq(chatRun.id, runId),
                    eq(chatRun.chatId, chatId),
                    eq(chatRun.status, "running"),
                    lt(chatRun.updatedAt, staleCutoff)
                  )
                )
                .returning({ id: chatRun.id });

              if (crashedRows.at(0) === undefined) {
                return false;
              }

              if (partialMessage !== null) {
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
                    id: partialMessage.id,
                    parts: partialMessage.parts,
                    role: partialMessage.role,
                    seq: (highestRows.at(0)?.seq ?? -1) + 1,
                  })
                  .onConflictDoNothing({ target: chatMessage.id });
              }

              return true;
            }
          );

          if (recovered) {
            nextSeqByRunId.delete(runId);
          }

          return recovered;
        })
      ),

    finishRun: (runId, status) =>
      withChatRunError("finishRun")(
        Effect.tryPromise(async () => {
          await database
            .update(chatRun)
            .set({ status })
            .where(and(eq(chatRun.id, runId), eq(chatRun.status, "running")));
          nextSeqByRunId.delete(runId);
        })
      ),

    findRunningRun: (chatId, userId) =>
      withChatRunError("findRunningRun")(
        Effect.tryPromise(() =>
          database
            .select({
              id: chatRun.id,
              chatId: chatRun.chatId,
              status: chatRun.status,
              createdAt: chatRun.createdAt,
              updatedAt: chatRun.updatedAt,
            })
            .from(chatRun)
            .innerJoin(chat, eq(chatRun.chatId, chat.id))
            .where(
              and(
                eq(chatRun.chatId, chatId),
                eq(chat.id, chatId),
                eq(chat.userId, userId),
                eq(chatRun.status, "running")
              )
            )
            .orderBy(desc(chatRun.createdAt))
            .limit(1)
        )
      ).pipe(
        Effect.map((rows) =>
          Option.fromNullishOr(rows.at(0)).pipe(Option.map(rowToRunRecord))
        )
      ),

    getRun: (runId) =>
      withChatRunError("getRun")(
        Effect.tryPromise(() =>
          database
            .select({
              id: chatRun.id,
              chatId: chatRun.chatId,
              status: chatRun.status,
              createdAt: chatRun.createdAt,
              updatedAt: chatRun.updatedAt,
            })
            .from(chatRun)
            .where(eq(chatRun.id, runId))
            .limit(1)
        )
      ).pipe(
        Effect.map((rows) =>
          Option.fromNullishOr(rows.at(0)).pipe(Option.map(rowToRunRecord))
        )
      ),

    listChunks: (runId, afterSeq) =>
      withChatRunError("listChunks")(
        Effect.tryPromise(() =>
          database
            .select({
              seq: chatRunChunk.seq,
              chunk: chatRunChunk.chunk,
            })
            .from(chatRunChunk)
            .where(
              afterSeq === undefined
                ? eq(chatRunChunk.runId, runId)
                : and(
                    eq(chatRunChunk.runId, runId),
                    gt(chatRunChunk.seq, afterSeq)
                  )
            )
            .orderBy(asc(chatRunChunk.seq))
        )
      ).pipe(
        Effect.map((rows) =>
          rows.map((row) => ({
            chunk: row.chunk,
            seq: row.seq,
          }))
        )
      ),

    findStaleRuns: (stalenessMs) =>
      withChatRunError("findStaleRuns")(
        Effect.tryPromise(async () => {
          const staleCutoff = new Date(Date.now() - stalenessMs);

          return await database
            .select({
              chatId: chatRun.chatId,
              id: chatRun.id,
              userId: chat.userId,
            })
            .from(chat)
            .innerJoin(chatRun, eq(chatRun.chatId, chat.id))
            .where(
              and(
                eq(chatRun.status, "running"),
                lt(chatRun.updatedAt, staleCutoff)
              )
            )
            .orderBy(asc(chatRun.updatedAt));
        })
      ),
  } satisfies ChatRunStoreContract;
}
