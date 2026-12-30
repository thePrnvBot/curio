/**
 * Site-wide narration prefill.
 *
 * The guided explanation player already prefetches the lesson it has open.
 * This sweep keeps the voice worker busy for the whole signed-in session:
 * every guided lesson in the learner's ACTIVE courses is walked in reading
 * order and any sentence missing from the IndexedDB cache is synthesized.
 * Cache hits are nearly free, so repeated sweeps mostly re-probe existing
 * lines and pick up lessons that were generated (or edited) since the last
 * pass. Completed courses are left to the player's on-open prefetch so the
 * bounded cache is not churned by re-reading finished material.
 */

import type {
  CourseDetail,
  CourseLessonDetail,
  CourseSummary,
  LessonContent,
} from "@curio/api/domain/course";

import { narrationSentences } from "@/components/course/guided-explanation-timing";

/** Flattens a guided explanation into the exact sentence strings the player
 * narrates. Other lesson kinds have no narration and return an empty list. */
export function guidedLessonSentences(
  content: LessonContent | null | undefined
): string[] {
  if (content === null || content === undefined) {
    return [];
  }
  if (content.kind !== "guided-explanation") {
    return [];
  }
  return content.steps.flatMap((step) => narrationSentences(step.narration));
}

export interface VoiceBackgroundSweepDeps {
  /** False to stop between lessons/sentences (preference change, unmount). */
  readonly isCancelled?: () => boolean;
  readonly getCourse: (courseId: string) => Promise<CourseDetail>;
  readonly getLesson: (input: {
    readonly courseId: string;
    readonly lessonId: string;
  }) => Promise<CourseLessonDetail>;
  /** Cache-presence probe that avoids materializing audio on repeat sweeps. */
  readonly isCached?: (text: string) => Promise<boolean>;
  readonly listCourses: () => Promise<readonly CourseSummary[]>;
  /** True while user-facing narration is playing; the sweep pauses between
   * lines so playback never queues behind background prefetch work. */
  readonly shouldYield?: () => boolean;
  /** True when the utterance is ready; false when synthesis failed. */
  readonly synthesize: (text: string) => Promise<boolean>;
  /** How long to wait before re-checking `shouldYield`. Tests pass 0. */
  readonly yieldPollMs?: number;
}

export interface VoiceBackgroundSweepResult {
  readonly cancelled: boolean;
  readonly failedLessons: number;
  readonly lessonsVisited: number;
  readonly linesQueued: number;
}

/** How often to re-check whether playback took the engine back. */
const DEFAULT_YIELD_POLL_MS = 200;

function sleep(ms: number): Promise<void> {
  // oxlint-disable-next-line promise/avoid-new
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Waits while user-facing narration owns the engine, so prefetch never makes
 * pressing Play wait behind a background line. */
async function waitForClearLane(
  deps: VoiceBackgroundSweepDeps,
  cancelled: () => boolean
): Promise<void> {
  const pollMs = deps.yieldPollMs ?? DEFAULT_YIELD_POLL_MS;
  while (!cancelled() && deps.shouldYield?.() === true) {
    // oxlint-disable-next-line no-await-in-loop -- polling is the wait
    await sleep(pollMs);
  }
}

/** Walks every course/lesson sequentially. Server or synthesis failures only
 * skip the affected lesson; the next sweep retries. */
export async function runVoiceBackgroundSweep(
  deps: VoiceBackgroundSweepDeps
): Promise<VoiceBackgroundSweepResult> {
  const cancelled = (): boolean => deps.isCancelled?.() === true;
  const seenSentences = new Set<string>();
  let failedLessons = 0;
  let lessonsVisited = 0;
  let linesQueued = 0;

  let courses: readonly CourseSummary[];
  try {
    courses = await deps.listCourses();
  } catch {
    return {
      cancelled: false,
      failedLessons: 1,
      lessonsVisited: 0,
      linesQueued: 0,
    };
  }

  for (const course of courses) {
    if (cancelled()) {
      return { cancelled: true, failedLessons, lessonsVisited, linesQueued };
    }
    // Completed courses are only prefetched by the player when reopened;
    // sweeping them here would churn the bounded utterance cache. New work
    // is exactly the active course(s) the learner is moving through.
    if (course.status !== "active") {
      continue;
    }
    let detail: CourseDetail;
    try {
      // oxlint-disable-next-line no-await-in-loop -- courses are fetched in order so the most recent course fills first
      detail = await deps.getCourse(course.id);
    } catch {
      failedLessons += 1;
      continue;
    }
    for (const lesson of detail.sections.flatMap(
      (section) => section.lessons
    )) {
      if (cancelled()) {
        return { cancelled: true, failedLessons, lessonsVisited, linesQueued };
      }
      if (lesson.kind !== "guided-explanation" || !lesson.hasContent) {
        continue;
      }
      lessonsVisited += 1;
      let lessonDetail: CourseLessonDetail;
      try {
        // oxlint-disable-next-line no-await-in-loop -- lesson content is fetched in reading order
        lessonDetail = await deps.getLesson({
          courseId: course.id,
          lessonId: lesson.id,
        });
      } catch {
        failedLessons += 1;
        continue;
      }
      let lessonSynthesisFailed = false;
      for (const sentence of guidedLessonSentences(lessonDetail.content)) {
        if (cancelled()) {
          return {
            cancelled: true,
            failedLessons,
            lessonsVisited,
            linesQueued,
          };
        }
        if (seenSentences.has(sentence)) {
          continue;
        }
        seenSentences.add(sentence);
        // oxlint-disable-next-line no-await-in-loop -- cache probes share the ordered prefill lane
        if (deps.isCached !== undefined && (await deps.isCached(sentence))) {
          continue;
        }
        // oxlint-disable-next-line no-await-in-loop -- pause point between lines
        await waitForClearLane(deps, cancelled);
        if (cancelled()) {
          return {
            cancelled: true,
            failedLessons,
            lessonsVisited,
            linesQueued,
          };
        }
        // Sequential on purpose: one synthesis engine, and the cache write of
        // each line should land before the next probe.
        try {
          // oxlint-disable-next-line no-await-in-loop -- one synthesis engine, sequentially used
          if (await deps.synthesize(sentence)) {
            linesQueued += 1;
          } else {
            lessonSynthesisFailed = true;
          }
        } catch {
          // A single provider failure should not stop prefetch for other lines
          // or lessons; the next sweep can retry this lesson.
          lessonSynthesisFailed = true;
        }
      }
      if (lessonSynthesisFailed) {
        failedLessons += 1;
      }
    }
  }

  return { cancelled: false, failedLessons, lessonsVisited, linesQueued };
}
