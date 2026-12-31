import { sqliteTable, text } from "drizzle-orm/sqlite-core";

import { currentTimestampMs, timestampMs } from "./columns";

/** Saved chat model choice. Absence of a row means "use the server's default
 * provider from the environment". */
export const modelSettings = sqliteTable("model_settings", {
  id: text("id").primaryKey().default("default"),
  /** "openai" uses the official OpenAI provider; "openai-compatible" talks
   * chat-completions at a saved base URL (GLM, Kimi, DeepSeek...). */
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  /** Required for openai-compatible; ignored for openai. */
  baseUrl: text("base_url"),
  /** Saved API key; when null the web app falls back to the server
   * environment key. */
  apiKey: text("api_key"),
  createdAt: timestampMs("created_at").default(currentTimestampMs()).notNull(),
  updatedAt: timestampMs("updated_at")
    .default(currentTimestampMs())
    .$onUpdate(() => new Date())
    .notNull(),
});
