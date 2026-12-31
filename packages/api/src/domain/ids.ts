import { z } from "zod";

const entityId = z.string().min(1).max(64);

/**
 * Canonical entity identifiers. Branding is compile-time only: tRPC and tool
 * inputs accept plain strings, while handlers and Effect services receive
 * nominally distinct ids so swapping a course id for a lesson id is a type
 * error rather than a runtime 404.
 */
export const ChatIdSchema = entityId.brand<"ChatId">();

export const CourseIdSchema = entityId.brand<"CourseId">();

export const LessonIdSchema = entityId.brand<"LessonId">();

export const BadgeIdSchema = entityId.brand<"BadgeId">();

export const RunIdSchema = entityId.brand<"RunId">();

export type ChatId = z.infer<typeof ChatIdSchema>;

export type CourseId = z.infer<typeof CourseIdSchema>;

export type LessonId = z.infer<typeof LessonIdSchema>;

export type BadgeId = z.infer<typeof BadgeIdSchema>;

export type RunId = z.infer<typeof RunIdSchema>;
