ALTER TABLE `user_learning_preferences` RENAME TO `learning_preferences`;--> statement-breakpoint
ALTER TABLE `user_model_settings` RENAME TO `model_settings`;--> statement-breakpoint
ALTER TABLE `learning_preferences` RENAME COLUMN `user_id` TO `id`;--> statement-breakpoint
ALTER TABLE `model_settings` RENAME COLUMN `user_id` TO `id`;--> statement-breakpoint
DELETE FROM `learning_preferences` WHERE `id` NOT IN (SELECT `id` FROM `learning_preferences` ORDER BY `updated_at` DESC LIMIT 1);--> statement-breakpoint
UPDATE `learning_preferences` SET `id` = 'default';--> statement-breakpoint
DELETE FROM `model_settings` WHERE `id` NOT IN (SELECT `id` FROM `model_settings` ORDER BY `updated_at` DESC LIMIT 1);--> statement-breakpoint
UPDATE `model_settings` SET `id` = 'default';--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_chat` (
	`id` text PRIMARY KEY,
	`title` text DEFAULT 'New chat' NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_chat`(`id`, `title`, `created_at`, `updated_at`) SELECT `id`, `title`, `created_at`, `updated_at` FROM `chat`;--> statement-breakpoint
DROP TABLE `chat`;--> statement-breakpoint
ALTER TABLE `__new_chat` RENAME TO `chat`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_course` (
	`id` text PRIMARY KEY,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`lesson_count` integer DEFAULT 0 NOT NULL,
	`completed_lesson_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT "course_lesson_count_nonnegative_check" CHECK("lesson_count" >= 0),
	CONSTRAINT "course_completed_lesson_count_nonnegative_check" CHECK("completed_lesson_count" >= 0),
	CONSTRAINT "course_completed_lte_lesson_count_check" CHECK("completed_lesson_count" <= "lesson_count")
);
--> statement-breakpoint
INSERT INTO `__new_course`(`id`, `title`, `description`, `status`, `lesson_count`, `completed_lesson_count`, `created_at`, `updated_at`) SELECT `id`, `title`, `description`, `status`, `lesson_count`, `completed_lesson_count`, `created_at`, `updated_at` FROM `course`;--> statement-breakpoint
DROP TABLE `course`;--> statement-breakpoint
ALTER TABLE `__new_course` RENAME TO `course`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_course_badge` (
	`id` text PRIMARY KEY,
	`course_id` text,
	`label` text NOT NULL,
	`earned_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_course_badge_course_id_course_id_fk` FOREIGN KEY (`course_id`) REFERENCES `course`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
INSERT INTO `__new_course_badge`(`id`, `course_id`, `label`, `earned_at`) SELECT `id`, `course_id`, `label`, `earned_at` FROM `course_badge`;--> statement-breakpoint
DROP TABLE `course_badge`;--> statement-breakpoint
ALTER TABLE `__new_course_badge` RENAME TO `course_badge`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_learning_preferences` (
	`id` text PRIMARY KEY DEFAULT 'default',
	`custom_instructions` text DEFAULT '' NOT NULL,
	`module_kinds` text DEFAULT '["video","cards","animation","recap","guided-explanation"]' NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_learning_preferences`(`id`, `custom_instructions`, `module_kinds`, `created_at`, `updated_at`) SELECT `id`, `custom_instructions`, `module_kinds`, `created_at`, `updated_at` FROM `learning_preferences`;--> statement-breakpoint
DROP TABLE `learning_preferences`;--> statement-breakpoint
ALTER TABLE `__new_learning_preferences` RENAME TO `learning_preferences`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_model_settings` (
	`id` text PRIMARY KEY DEFAULT 'default',
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`base_url` text,
	`api_key` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_model_settings`(`id`, `provider`, `model`, `base_url`, `api_key`, `created_at`, `updated_at`) SELECT `id`, `provider`, `model`, `base_url`, `api_key`, `created_at`, `updated_at` FROM `model_settings`;--> statement-breakpoint
DROP TABLE `model_settings`;--> statement-breakpoint
ALTER TABLE `__new_model_settings` RENAME TO `model_settings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
DROP INDEX IF EXISTS `chat_userId_updatedAt_idx`;--> statement-breakpoint
DROP INDEX IF EXISTS `course_userId_updatedAt_idx`;--> statement-breakpoint
DROP INDEX IF EXISTS `course_badge_userId_earnedAt_idx`;--> statement-breakpoint
DROP INDEX IF EXISTS `course_badge_user_course_idx`;--> statement-breakpoint
DROP INDEX IF EXISTS `account_userId_idx`;--> statement-breakpoint
DROP INDEX IF EXISTS `session_userId_idx`;--> statement-breakpoint
DROP INDEX IF EXISTS `session_expiresAt_idx`;--> statement-breakpoint
DROP INDEX IF EXISTS `verification_identifier_idx`;--> statement-breakpoint
CREATE INDEX `chat_updatedAt_idx` ON `chat` (`updated_at`);--> statement-breakpoint
CREATE INDEX `course_updatedAt_idx` ON `course` (`updated_at`);--> statement-breakpoint
CREATE INDEX `course_badge_earnedAt_idx` ON `course_badge` (`earned_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `course_badge_courseId_idx` ON `course_badge` (`course_id`);--> statement-breakpoint
DROP TABLE `account`;--> statement-breakpoint
DROP TABLE `session`;--> statement-breakpoint
DROP TABLE `user`;--> statement-breakpoint
DROP TABLE `verification`;