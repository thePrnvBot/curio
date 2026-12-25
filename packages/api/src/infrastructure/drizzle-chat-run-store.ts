import type { Database } from "@curio/db";
import { chat, chatRun, chatRunChunk } from "@curio/db/schema/chat";
import { and, asc, desc, eq, gt, inArray, lt } from "drizzle-orm";
import { Effect, Option, Predicate } from "effect";

import { ChatOperationFailed, ChatNotFound } from "../domain/chat";
import { ChatRunInFlight } from "../domain/chat-run-in-flight";
import type {
  ChatRunChunkRecord,
  ChatRunRecord,
  ChatRunStatus,
  ChatRunStoreContract,
  CrashedChatRun,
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
export function decodeRunStatus(status: string): ChatRunStatus {
  return CHAT_RUN_STATUSES.find((candidate) => candidate === status) ?? "error";
}

/** Run admission failures must keep their tag: routers answer 404 for a
 * foreign chat id and 409 for a run already in flight, and the old
 * `mapError` wrapper silently flattened both into a generic 500. */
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

/** Only `createRun` raises admission failures inside the wrapped effect. */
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
}): ChatRunRecord {
  return {
    chatId: row.chatId,
    createdAt: row.createdAt.toISOString(),
    id: row.id,
    status: decodeRunStatus(row.status),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const RUN_ID_PREFIX = "run";

/**
 * Postgres reports unique-constraint violations with SQLSTATE 23505; drivers
 * and query builders may wrap the original error in a `cause` chain, so the
 * check walks outward from whatever was thrown.
 */
export function isUniqueViolation(cause: unknown): boolean {
  let current: unknown = cause;
  for (let depth = 0; depth < 5; depth += 1) {
    if (current === null || typeof current !== "object") {
      return false;
    }
    const candidate = current as {
      readonly cause?: unknown;
      readonly code?: unknown;
    };
    if (candidate.code === "23505") {
      return true;
    }
    current = candidate.cause;
  }
  return false;
}

export function createDrizzleChatRunStore(
  database: Database
): ChatRunStoreContract {
  /**
   * In-memory cursor: the next chunk seq per run (seqs are 0-based and
   * strictly increasing). The map removes the max(seq) round-trip from
   * every batch; the unique (runId, seq) constraint remains the arbiter,
   * and a violation re-reads max(seq) once — which also covers a server
   * restart or another process writing the same run.
   */
  const nextSeqByRunId = new Map<string, number>();

  const readHighestSeq = async (runId: string): Promise<number> => {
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
          // The partial unique index on `(chatId) WHERE status = 'running'`
          // rejects a concurrent second run; no check-then-act gap remains.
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
          if (startSeq === undefined) {
            // Restart recovery: no cursor in memory yet, sync from storage.
            startSeq = (await readHighestSeq(runId)) + 1;
          }
          const insertBatch = async (baseSeq: number): Promise<void> => {
            await database.transaction(async (transactionDatabase) => {
              await transactionDatabase.insert(chatRunChunk).values(
                chunks.map((chunk, offset) => ({
                  chunk,
                  runId,
                  seq: baseSeq + offset,
                }))
              );
              // Touch the run so a live writer is never mistaken for a dead one.
              await transactionDatabase
                .update(chatRun)
                .set({ updatedAt: new Date() })
                .where(eq(chatRun.id, runId));
            });
          };
          try {
            await insertBatch(startSeq);
          } catch (error: unknown) {
            if (!isUniqueViolation(error)) {
              throw error;
            }
            // Lost an in-memory race or another process wrote this run:
            // re-sync from the committed max once and retry.
            const recoveredSeq = (await readHighestSeq(runId)) + 1;
            await insertBatch(recoveredSeq);
            startSeq = recoveredSeq;
          }
          nextSeqByRunId.set(runId, startSeq + chunks.length);
        })
      ),

    crashRunIfStale: (runId, stalenessMs) =>
      withChatRunError("crashRunIfStale")(
        Effect.tryPromise(async () => {
          const staleCutoff = new Date(Date.now() - stalenessMs);
          // The cutoff is checked against the row's current timestamp inside
          // the atomic UPDATE. This both handles timestamp precision better
          // than round-tripping a JS Date and lets a concurrent chunk writer
          // refresh the row before the claim is applied.
          const claimedRows = await database
            .update(chatRun)
            .set({ status: "crashed" })
            .where(
              and(
                eq(chatRun.id, runId),
                eq(chatRun.status, "running"),
                lt(chatRun.updatedAt, staleCutoff)
              )
            )
            .returning({ id: chatRun.id });
          if (claimedRows.at(0) !== undefined) {
            nextSeqByRunId.delete(runId);
            return true;
          }
          return false;
        })
      ),

    finishRun: (runId, status) =>
      withChatRunError("finishRun")(
        Effect.tryPromise(async () => {
          await database
            .update(chatRun)
            .set({ status })
            .where(and(eq(chatRun.id, runId), eq(chatRun.status, "running")));
          // The run is terminal: forget the seq cursor so the map cannot leak.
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
        Effect.map((rows): ChatRunChunkRecord[] =>
          rows.map((row) => ({
            chunk: row.chunk,
            seq: row.seq,
          }))
        )
      ),

    crashStaleRuns: (stalenessMs) =>
      withChatRunError("crashStaleRuns")(
        Effect.tryPromise(async (): Promise<CrashedChatRun[]> => {
          const staleCutoff = new Date(Date.now() - stalenessMs);
          const staleRuns = await database
            .update(chatRun)
            .set({ status: "crashed" })
            .where(
              and(
                eq(chatRun.status, "running"),
                lt(chatRun.updatedAt, staleCutoff)
              )
            )
            .returning({ chatId: chatRun.chatId, id: chatRun.id });
          // Their writers are gone; the cursors must not outlive them.
          for (const staleRun of staleRuns) {
            nextSeqByRunId.delete(staleRun.id);
          }
          if (staleRuns.length === 0) {
            return [];
          }
          const owners = await database
            .select({ chatId: chat.id, userId: chat.userId })
            .from(chat)
            .where(
              inArray(
                chat.id,
                staleRuns.map((staleRun) => staleRun.chatId)
              )
            );
          const ownerByChatId = new Map(
            owners.map((owner) => [owner.chatId, owner.userId])
          );
          return staleRuns.flatMap((staleRun) => {
            const userId = ownerByChatId.get(staleRun.chatId);
            return userId === undefined
              ? []
              : [{ chatId: staleRun.chatId, id: staleRun.id, userId }];
          });
        })
      ),
  };
}
