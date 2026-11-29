DROP INDEX "chat_userId_idx";--> statement-breakpoint
DROP INDEX "chat_message_chatId_idx";--> statement-breakpoint
DROP INDEX "chat_run_chatId_idx";--> statement-breakpoint
DROP INDEX "course_userId_idx";--> statement-breakpoint
DROP INDEX "course_badge_userId_idx";--> statement-breakpoint
DROP INDEX "course_lesson_courseId_idx";--> statement-breakpoint
DROP INDEX "course_section_courseId_idx";--> statement-breakpoint
DROP INDEX "user_model_settings_userId_idx";--> statement-breakpoint
ALTER TABLE "chat_message" ADD COLUMN "seq" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
/* Backfill seq as the 0-based message index within each chat, ordered the
   same way the store reads messages back (created_at, then id). */
UPDATE "chat_message" SET "seq" = sub.rn - 1 FROM (SELECT "id", ROW_NUMBER() OVER (PARTITION BY "chat_id" ORDER BY "created_at" ASC, "id" ASC) AS rn FROM "chat_message") sub WHERE "chat_message"."id" = sub."id";--> statement-breakpoint
ALTER TABLE "chat" DROP COLUMN "is_archived";--> statement-breakpoint
DROP INDEX "chat_run_chunk_runId_seq_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "chat_run_chunk_runId_seq_idx" ON "chat_run_chunk" ("run_id","seq");--> statement-breakpoint
CREATE INDEX "session_expiresAt_idx" ON "session" ("expires_at");--> statement-breakpoint
CREATE INDEX "chat_userId_updatedAt_idx" ON "chat" ("user_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "chat_message_chatId_seq_idx" ON "chat_message" ("chat_id","seq");--> statement-breakpoint
CREATE INDEX "chat_run_chatId_createdAt_idx" ON "chat_run" ("chat_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "chat_run_running_updatedAt_idx" ON "chat_run" ("updated_at") WHERE "status" = 'running';--> statement-breakpoint
CREATE INDEX "course_userId_updatedAt_idx" ON "course" ("user_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "course_badge_userId_earnedAt_idx" ON "course_badge" ("user_id","earned_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "course_badge_courseId_idx" ON "course_badge" ("course_id");--> statement-breakpoint
CREATE INDEX "course_lesson_courseId_position_idx" ON "course_lesson" ("course_id","position");--> statement-breakpoint
CREATE INDEX "course_lesson_sectionId_idx" ON "course_lesson" ("section_id");--> statement-breakpoint
CREATE INDEX "course_section_courseId_position_idx" ON "course_section" ("course_id","position");--> statement-breakpoint
ALTER TABLE "course_lesson" DROP CONSTRAINT "course_lesson_section_id_course_section_id_fkey", ADD CONSTRAINT "course_lesson_section_id_course_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "course_section"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "course" ADD CONSTRAINT "course_lesson_count_nonnegative_check" CHECK ("lesson_count" >= 0);--> statement-breakpoint
ALTER TABLE "course" ADD CONSTRAINT "course_completed_lesson_count_nonnegative_check" CHECK ("completed_lesson_count" >= 0);--> statement-breakpoint
/* Legacy rows can carry completed_lesson_count > lesson_count; clamp them
   before the invariant check below lands. */
UPDATE "course" SET "completed_lesson_count" = least("completed_lesson_count", "lesson_count") WHERE "completed_lesson_count" > "lesson_count";--> statement-breakpoint
ALTER TABLE "course" ADD CONSTRAINT "course_completed_lte_lesson_count_check" CHECK ("completed_lesson_count" <= "lesson_count");--> statement-breakpoint
ALTER TABLE "course_lesson" ADD CONSTRAINT "course_lesson_position_positive_check" CHECK ("position" > 0);