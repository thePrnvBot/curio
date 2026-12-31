import type { UIMessage, UIMessageChunk } from "ai";
import type { Effect, Option } from "effect";
import { Context } from "effect";

import type { ChatNotFound, ChatOperationFailed } from "../domain/chat";
import type { ChatRunInFlight } from "../domain/chat-run-in-flight";

export type ChatRunStatus =
  | "running"
  | "done"
  | "stopped"
  | "error"
  | "crashed";

export type ChatRunExitStatus = Exclude<ChatRunStatus, "running">;

export interface ChatRunRecord {
  readonly id: string;
  readonly chatId: string;
  readonly status: ChatRunStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ChatRunChunkRecord {
  readonly seq: number;
  readonly chunk: UIMessageChunk;
}

/** A stale run candidate, identified by its run and chat before recovery begins. */
export interface StaleChatRun {
  readonly chatId: string;
  readonly id: string;
}

export interface RecoverStaleChatRunInput extends StaleChatRun {
  readonly partialMessage: Pick<UIMessage, "id" | "parts" | "role"> | null;
  readonly stalenessMs: number;
}

/**
 * Storage for durable chat agent runs. Every stream chunk is committed here
 * before a viewer sees it, so a client that reconnects replays the same
 * transcript the model produced and the run leaves an audit trail in the
 * database.
 */
export interface ChatRunStoreContract {
  /**
   * Atomically admits a new running run for an existing chat. Fails with
   * `ChatRunInFlight` when another run is already running: the partial unique
   * index in the database is the arbiter, so concurrent submits cannot both
   * start generation.
   */
  readonly createRun: (
    chatId: string
  ) => Effect.Effect<
    string,
    ChatOperationFailed | ChatRunInFlight | ChatNotFound
  >;

  /** Commits whole-chunk output for a run; also keeps the run fresh. */
  readonly appendChunks: (
    runId: string,
    chunks: readonly UIMessageChunk[]
  ) => Effect.Effect<void, ChatOperationFailed>;

  /**
   * Atomically persists the partial transcript and marks a still-stale run
   * crashed. The chat-row lock serializes this handoff with transcript writes
   * and new run admission; false means the run finished or was refreshed.
   */
  readonly recoverStaleRun: (
    input: RecoverStaleChatRunInput
  ) => Effect.Effect<boolean, ChatOperationFailed>;

  /** Marks the run terminal (`done`, `stopped`, `error` or `crashed`). */
  readonly finishRun: (
    runId: string,
    status: ChatRunExitStatus
  ) => Effect.Effect<void, ChatOperationFailed>;

  /** The currently running run for a chat, if one exists. */
  readonly findRunningRun: (
    chatId: string
  ) => Effect.Effect<Option.Option<ChatRunRecord>, ChatOperationFailed>;

  /** One run by id. Internal callers only; routes should resolve the chat's
   * active run through `findRunningRun`. */
  readonly getRun: (
    runId: string
  ) => Effect.Effect<Option.Option<ChatRunRecord>, ChatOperationFailed>;

  /** Committed chunks of a run, ordered, after the given sequence number. */
  readonly listChunks: (
    runId: string,
    afterSeq?: number
  ) => Effect.Effect<readonly ChatRunChunkRecord[], ChatOperationFailed>;

  /** Lists stale recovery candidates; each is revalidated by recoverStaleRun. */
  readonly findStaleRuns: (
    stalenessMs: number
  ) => Effect.Effect<readonly StaleChatRun[], ChatOperationFailed>;
}

export class ChatRunStore extends Context.Service<
  ChatRunStore,
  ChatRunStoreContract
>()("curio/ChatRunStore") {}
