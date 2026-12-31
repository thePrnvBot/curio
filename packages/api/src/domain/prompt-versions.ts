/**
 * Version stamps for generated content. Bump the matching version whenever a
 * prompt or output schema changes so stored outputs can be identified and
 * selectively regenerated.
 */
export const DIRECTOR_PROMPT_VERSION = "director-3";
export const LESSON_GENERATION_PROMPT_VERSION = "lesson-2";
export const ARTIFACT_GENERATION_PROMPT_VERSION = "artifact-2";
export const CHAT_TITLE_PROMPT_VERSION = "title-1";
export const RABBIT_HOLE_DIGEST_PROMPT_VERSION = "rabbit-digest-1";

export const LESSON_SCHEMA_VERSION = 1;
export const ARTIFACT_SCHEMA_VERSION = 1;
export const CHAT_TITLE_SCHEMA_VERSION = 1;
export const RABBIT_HOLE_DIGEST_SCHEMA_VERSION = 1;

export interface GenerationMetadata {
  readonly promptVersion: string;
  readonly schemaVersion: number;
}
