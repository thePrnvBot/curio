import { Data } from "effect";
import { z } from "zod";

import { describeCause } from "./cause-description";
import { COURSE_LESSON_KINDS } from "./course";
import type { CourseLessonKind } from "./course";

/** Bounded so one settings save cannot bloat every chat request. */
export const MAX_CUSTOM_INSTRUCTIONS_LENGTH = 4000;

/** Every module kind is offered until the learner says otherwise. */
export const DEFAULT_MODULE_KINDS: readonly CourseLessonKind[] =
  COURSE_LESSON_KINDS;

const moduleKindsInputSchema = z.array(z.string());

/**
 * Keeps a stored or submitted kind list usable: unknown values are dropped,
 * duplicates collapse, and the product order wins so the settings checklist
 * and the stored row never disagree about ordering. An empty result means the
 * input selected nothing, so the defaults apply — a course with zero module
 * kinds is not a valid preference.
 */
export function normalizeModuleKinds(
  value: readonly string[] | null | undefined
) {
  const parsed = moduleKindsInputSchema.safeParse(value);
  const requested = new Set(parsed.success ? parsed.data : []);

  const kept = COURSE_LESSON_KINDS.filter((kind) => requested.has(kind));

  return kept.length === 0 ? [...DEFAULT_MODULE_KINDS] : kept;
}

/** True when the learner narrowed the set below every available kind. */
export function hasRestrictedModuleKinds(
  kinds: readonly CourseLessonKind[]
) {
  return normalizeModuleKinds(kinds).length < COURSE_LESSON_KINDS.length;
}

/**
 * Adds or removes one kind, never returning an empty list: the last module is
 * what keeps course creation possible, so the toggle reports back unchanged
 * when the learner tries to turn it off.
 */
export function withModuleKindToggled(
  current: readonly CourseLessonKind[],
  kind: CourseLessonKind
) {
  const normalized = normalizeModuleKinds(current);
  const isEnabled = normalized.includes(kind);

  if (isEnabled && normalized.length === 1) {
    return normalized;
  }

  const next = isEnabled
    ? normalized.filter((candidate) => candidate !== kind)
    : [...normalized, kind];

  return normalizeModuleKinds(next);
}

/** True when two selections mean the same set (order and duplicates ignored). */
export function sameModuleKinds(
  left: readonly CourseLessonKind[],
  right: readonly CourseLessonKind[]
) {
  const a = normalizeModuleKinds(left);
  const b = normalizeModuleKinds(right);

  return a.length === b.length && a.every((kind, index) => kind === b[index]);
}

export class LearningPreferencesOperationFailed extends Data.TaggedError(
  "LearningPreferencesOperationFailed"
)<{
  readonly operation: string;
  readonly cause: unknown;
}> {
  override get message() {
    return `Learning preferences operation "${this.operation}" failed: ${describeCause(
      this.cause
    )}`;
  }
}
