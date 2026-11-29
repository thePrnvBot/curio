/** Bounded course-structure polling while the Director fills lessons. */

/** Fast cadence while lessons are actively landing. */
export const COURSE_POLL_INTERVAL_MS = 2500;
/** Slow cadence once filling has been running for a while. */
export const COURSE_POLL_BACKOFF_INTERVAL_MS = 30_000;
/** Switch to the slow cadence after this much sustained polling. */
export const COURSE_POLL_BACKOFF_AFTER_MS = 10 * 60 * 1000;
/** Stop outright after this long with no lesson gaining content. */
export const COURSE_POLL_STOP_AFTER_MS = 5 * 60 * 1000;

export interface CoursePollClock {
  /** The course still has unfilled lesson skeletons. */
  readonly hasUnfilledLesson: boolean;
  /** Milliseconds since a lesson last gained content, or since polling began. */
  readonly msSinceLastProgress: number;
  /** Milliseconds since this course began polling for content. */
  readonly msSincePollStart: number;
}

/** Next course refetch interval in milliseconds, or false to stop polling.
 * A filled course stops immediately; a filling course keeps its fast cadence,
 * backs off after sustained polling, and stops once a long stretch passes
 * without any lesson landing. */
export function coursePollInterval(clock: CoursePollClock): number | false {
  if (!clock.hasUnfilledLesson) {
    return false;
  }
  if (clock.msSinceLastProgress >= COURSE_POLL_STOP_AFTER_MS) {
    return false;
  }
  return clock.msSincePollStart >= COURSE_POLL_BACKOFF_AFTER_MS
    ? COURSE_POLL_BACKOFF_INTERVAL_MS
    : COURSE_POLL_INTERVAL_MS;
}

/** Cheap fingerprint of how far a course has filled. Any change means the
 * background generator landed content, which resets the no-progress window. */
export function courseProgressFingerprint(
  sections: readonly {
    readonly lessons: readonly { readonly hasContent: boolean }[];
  }[]
): string {
  const lessons = sections.flatMap((section) => section.lessons);
  const filled = lessons.filter((lesson) => lesson.hasContent).length;
  return `${filled}/${lessons.length}`;
}
