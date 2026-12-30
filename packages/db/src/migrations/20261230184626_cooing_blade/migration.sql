CREATE TABLE `account` (
	`id` text PRIMARY KEY,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_account_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL UNIQUE,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	CONSTRAINT `fk_session_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`email` text NOT NULL UNIQUE,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `chat` (
	`id` text PRIMARY KEY,
	`title` text DEFAULT 'New chat' NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_chat_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `chat_message` (
	`id` text PRIMARY KEY,
	`chat_id` text NOT NULL,
	`role` text NOT NULL,
	`parts` text NOT NULL,
	`seq` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_chat_message_chat_id_chat_id_fk` FOREIGN KEY (`chat_id`) REFERENCES `chat`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `chat_run` (
	`id` text PRIMARY KEY,
	`chat_id` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_chat_run_chat_id_chat_id_fk` FOREIGN KEY (`chat_id`) REFERENCES `chat`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `chat_run_chunk` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`run_id` text NOT NULL,
	`seq` integer NOT NULL,
	`chunk` text NOT NULL,
	CONSTRAINT `fk_chat_run_chunk_run_id_chat_run_id_fk` FOREIGN KEY (`run_id`) REFERENCES `chat_run`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `course` (
	`id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`lesson_count` integer DEFAULT 0 NOT NULL,
	`completed_lesson_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_course_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT "course_lesson_count_nonnegative_check" CHECK("lesson_count" >= 0),
	CONSTRAINT "course_completed_lesson_count_nonnegative_check" CHECK("completed_lesson_count" >= 0),
	CONSTRAINT "course_completed_lte_lesson_count_check" CHECK("completed_lesson_count" <= "lesson_count")
);
--> statement-breakpoint
CREATE TABLE `course_badge` (
	`id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`course_id` text,
	`label` text NOT NULL,
	`earned_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_course_badge_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_course_badge_course_id_course_id_fk` FOREIGN KEY (`course_id`) REFERENCES `course`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `course_lesson` (
	`id` text PRIMARY KEY,
	`course_id` text NOT NULL,
	`section_id` text,
	`position` integer NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`content` text,
	`generation_failed_at` integer,
	`completed_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_course_lesson_course_id_course_id_fk` FOREIGN KEY (`course_id`) REFERENCES `course`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_course_lesson_section_id_course_section_id_fk` FOREIGN KEY (`section_id`) REFERENCES `course_section`(`id`) ON DELETE SET NULL,
	CONSTRAINT "course_lesson_position_positive_check" CHECK("position" > 0)
);
--> statement-breakpoint
CREATE TABLE `course_section` (
	`id` text PRIMARY KEY,
	`course_id` text NOT NULL,
	`position` integer NOT NULL,
	`title` text NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_course_section_course_id_course_id_fk` FOREIGN KEY (`course_id`) REFERENCES `course`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `user_learning_preferences` (
	`user_id` text PRIMARY KEY,
	`custom_instructions` text DEFAULT '' NOT NULL,
	`module_kinds` text DEFAULT '["video","cards","animation","recap","guided-explanation"]' NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_user_learning_preferences_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `user_model_settings` (
	`user_id` text PRIMARY KEY,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`base_url` text,
	`api_key` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_user_model_settings_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `account_userId_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE INDEX `session_userId_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE INDEX `session_expiresAt_idx` ON `session` (`expires_at`);--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);--> statement-breakpoint
CREATE INDEX `chat_userId_updatedAt_idx` ON `chat` (`user_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `chat_message_chatId_seq_idx` ON `chat_message` (`chat_id`,`seq`);--> statement-breakpoint
CREATE INDEX `chat_run_chatId_createdAt_idx` ON `chat_run` (`chat_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `chat_run_one_running_per_chat_idx` ON `chat_run` (`chat_id`) WHERE "chat_run"."status" = 'running';--> statement-breakpoint
CREATE INDEX `chat_run_running_updatedAt_idx` ON `chat_run` (`updated_at`) WHERE "chat_run"."status" = 'running';--> statement-breakpoint
CREATE UNIQUE INDEX `chat_run_chunk_runId_seq_idx` ON `chat_run_chunk` (`run_id`,`seq`);--> statement-breakpoint
CREATE INDEX `course_userId_updatedAt_idx` ON `course` (`user_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `course_badge_userId_earnedAt_idx` ON `course_badge` (`user_id`,`earned_at`);--> statement-breakpoint
CREATE INDEX `course_badge_courseId_idx` ON `course_badge` (`course_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `course_badge_user_course_idx` ON `course_badge` (`user_id`,`course_id`);--> statement-breakpoint
CREATE INDEX `course_lesson_courseId_position_idx` ON `course_lesson` (`course_id`,`position`);--> statement-breakpoint
CREATE INDEX `course_lesson_sectionId_idx` ON `course_lesson` (`section_id`);--> statement-breakpoint
CREATE INDEX `course_section_courseId_position_idx` ON `course_section` (`course_id`,`position`);