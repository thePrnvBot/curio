import { sqliteTable, text } from "drizzle-orm/sqlite-core";

import { user } from "./auth";
import { currentTimestampMs, timestampMs } from "./columns";

/** Per-user chat model choice. Empty rows (absence of a row) mean "use the
 * server's default provider from the environment". */
export const userModelSettings = sqliteTable("user_model_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** "openai" uses the official OpenAI provider; "openai-compatible" talks
   * chat-completions at a user-specified base URL (GLM, Kimi, DeepSeek...). */
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  /** Required for openai-compatible; ignored for openai. */
  baseUrl: text("base_url"),
  /** Personal API key; when null the web app falls back to the server
   * environment key. */
  apiKey: text("api_key"),
  createdAt: timestampMs("created_at").default(currentTimestampMs()).notNull(),
  updatedAt: timestampMs("updated_at")
    .default(currentTimestampMs())
    .$onUpdate(() => new Date())
    .notNull(),
});
