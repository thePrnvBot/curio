import type { UIMessage, UIMessageChunk } from "ai";
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { user } from "./auth";

export const chat = pgTable(
  "chat",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull().default("New chat"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    // Sidebar list: a user's chats, most recently active first.
    index("chat_userId_updatedAt_idx").on(table.userId, table.updatedAt.desc()),
  ]
);

export const chatMessage = pgTable(
  "chat_message",
  {
    id: text("id").primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    // Plain text by design: readers degrade unknown legacy roles instead of
    // rejecting the row, so no CHECK constraint here (same rationale for
    // chat_run.status and course_lesson.kind).
    role: text("role").notNull(),
    parts: jsonb("parts").$type<UIMessage["parts"]>().notNull(),
    // 0-based position within the chat, rewritten by the store on every
    // message replace so ordering no longer leans on timestamps.
    seq: integer("seq").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    // Transcript load: one chat's messages in seq order. `created_at` and id
    // only break ties for rows written before seq existed.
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
export const chatRun = pgTable(
  "chat_run",
  {
    id: text("id").primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("running"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    // Run history: a chat's runs, newest first.
    index("chat_run_chatId_createdAt_idx").on(
      table.chatId,
      table.createdAt.desc()
    ),
    // Two submits racing for the same chat must not both start a run. The
    // database is the arbiter: a second `running` row violates the index.
    uniqueIndex("chat_run_one_running_per_chat_idx")
      .on(table.chatId)
      .where(sql`${table.status} = 'running'`),
    // Boot sweep: stalled-run detection scans `status = 'running'` with an
    // `updated_at` older than the liveness cutoff. Partial, so finished
    // runs never bloat it.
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
export const chatRunChunk = pgTable(
  "chat_run_chunk",
  {
    id: serial("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => chatRun.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    chunk: jsonb("chunk").$type<UIMessageChunk>().notNull(),
  },
  (table) => [
    // Chunk order is replay order: a duplicated (run, seq) would corrupt
    // the transcript, so the database enforces it.
    uniqueIndex("chat_run_chunk_runId_seq_idx").on(table.runId, table.seq),
  ]
);
