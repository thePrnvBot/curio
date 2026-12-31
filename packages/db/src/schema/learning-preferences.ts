import { sql } from "drizzle-orm";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";

import { currentTimestampMs, timestampMs } from "./columns";

/** Guidance for the Director: learning style, pacing, tone, depth and study
 * strategies. Absence of a row means "no custom instructions". Stored
 * separately from the model-provider settings so clearing a custom provider
 * never wipes the learner's preferences. */
export const learningPreferences = sqliteTable("learning_preferences", {
  id: text("id").primaryKey().default("default"),
  customInstructions: text("custom_instructions").notNull().default(""),
  /** Course module kinds the Director may plan with. Stored as a JSON array
   * rather than an enum so a new kind never needs a migration; the API
   * narrows and normalizes whatever a row holds. */
  moduleKinds: text("module_kinds", { mode: "json" })
    .$type<readonly string[]>()
    .notNull()
    .default(sql`'["video","cards","animation","recap","guided-explanation"]'`),
  createdAt: timestampMs("created_at").default(currentTimestampMs()).notNull(),
  updatedAt: timestampMs("updated_at")
    .default(currentTimestampMs())
    .$onUpdate(() => new Date())
    .notNull(),
});
