import { sql } from "drizzle-orm";
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { user } from "./auth";

/** Per-user guidance for the Director: learning style, pacing, tone, depth and
 * study strategies. Absence of a row means "no custom instructions". Stored
 * separately from the model-provider settings so clearing a custom provider
 * never wipes the learner's preferences. */
export const userLearningPreferences = pgTable("user_learning_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  customInstructions: text("custom_instructions").notNull().default(""),
  /** Course module kinds the Director may plan with. Text array rather than an
   * enum so a new kind never needs a migration; the API narrows and normalizes
   * whatever a row holds. */
  moduleKinds: text("module_kinds")
    .array()
    .notNull()
    .default(
      sql`ARRAY['video', 'cards', 'animation', 'recap', 'guided-explanation']::text[]`
    ),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});
