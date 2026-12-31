import type { UIMessage, UIMessageChunk } from "ai";
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { currentTimestampMs, timestampMs } from "./columns";

export const chat = sqliteTable(
  "chat",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull().default("New chat"),
    createdAt: timestampMs("created_at").default(currentTimestampMs()).notNull(),
    updatedAt: timestampMs("updated_at")
      .default(currentTimestampMs())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("chat_updatedAt_idx").on(table.updatedAt)]
);

export const chatMessage = sqliteTable(
  "chat_message",
  {
    id: text("id").primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    parts: text("parts", { mode: "json" }).$type<UIMessage["parts"]>().notNull(),
    seq: integer("seq").notNull().default(0),
    createdAt: timestampMs("created_at").default(currentTimestampMs()).notNull(),
  },
  (table) => [
    index("chat_message_chatId_seq_idx").on(table.chatId, table.seq),
  ]
);

/**
 * Durable agent runs: one row per generation started for a chat. The run
 * exists in storage before any model output is shown, so a client that
 * reopens the conversation mid-run replays the committed stream instead of
 * re-requesting the model. A run leaves "running" only when its writer has
 * flushed the final chunk (`done` after a full answer, `stopped` when the
 * user aborts, `error` on failure, `crashed` when a stalled run was marked
 * so after a server restart).
 */
export const chatRun = sqliteTable(
  "chat_run",
  {
    id: text("id").primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("running"),
    createdAt: timestampMs("created_at").default(currentTimestampMs()).notNull(),
    updatedAt: timestampMs("updated_at")
      .default(currentTimestampMs())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("chat_run_chatId_createdAt_idx").on(table.chatId, table.createdAt),
    uniqueIndex("chat_run_one_running_per_chat_idx")
      .on(table.chatId)
      .where(sql`${table.status} = 'running'`),
    index("chat_run_running_updatedAt_idx")
      .on(table.updatedAt)
      .where(sql`${table.status} = 'running'`),
  ]
);

/**
 * Committed stream chunks of one run, numbered in order. Tool-call and text
 * chunks land here before they are shown, which is what makes the transcript
 * reproducible after a disconnect.
 */
export const chatRunChunk = sqliteTable(
  "chat_run_chunk",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    runId: text("run_id")
      .notNull()
      .references(() => chatRun.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    chunk: text("chunk", { mode: "json" }).$type<UIMessageChunk>().notNull(),
  },
  (table) => [
    uniqueIndex("chat_run_chunk_runId_seq_idx").on(table.runId, table.seq),
  ]
);

/**
 * Token and estimated-cost counters keyed by scope. Chat scopes use the chat
 * id; background generators use stable scope ids such as `lesson-generation`.
 */
export const modelUsage = sqliteTable("model_usage", {
  scopeId: text("scope_id").primaryKey(),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  totalTokens: integer("total_tokens").notNull().default(0),
  /** Null when the model is absent from the cached pricing snapshot. */
  estimatedCostMicros: integer("estimated_cost_micros"),
  updatedAt: timestampMs("updated_at")
    .default(currentTimestampMs())
    .$onUpdate(() => new Date())
    .notNull(),
});
