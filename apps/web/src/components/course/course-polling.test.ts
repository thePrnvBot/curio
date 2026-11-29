import { describe, expect, it } from "vitest";

import {
  COURSE_POLL_BACKOFF_AFTER_MS,
  COURSE_POLL_BACKOFF_INTERVAL_MS,
  COURSE_POLL_INTERVAL_MS,
  COURSE_POLL_STOP_AFTER_MS,
  coursePollInterval,
  courseProgressFingerprint,
} from "./course-polling";

describe("coursePollInterval", () => {
  it("stops once every lesson has content", () => {
    expect(
      coursePollInterval({
        hasUnfilledLesson: false,
        msSinceLastProgress: 0,
        msSincePollStart: 0,
      })
    ).toBe(false);
  });

  it("polls quickly while lessons are landing", () => {
    expect(
      coursePollInterval({
        hasUnfilledLesson: true,
        msSinceLastProgress: 30_000,
        msSincePollStart: 60_000,
      })
    ).toBe(COURSE_POLL_INTERVAL_MS);
  });

  it("backs off after sustained polling", () => {
    expect(
      coursePollInterval({
        hasUnfilledLesson: true,
        msSinceLastProgress: 60_000,
        msSincePollStart: COURSE_POLL_BACKOFF_AFTER_MS + 1,
      })
    ).toBe(COURSE_POLL_BACKOFF_INTERVAL_MS);
  });

  it("keeps the fast cadence before the backoff threshold even without progress", () => {
    expect(
      coursePollInterval({
        hasUnfilledLesson: true,
        msSinceLastProgress: 4 * 60 * 1000,
        msSincePollStart: COURSE_POLL_BACKOFF_AFTER_MS - 1,
      })
    ).toBe(COURSE_POLL_INTERVAL_MS);
  });

  it("stops after a sustained no-progress window", () => {
    expect(
      coursePollInterval({
        hasUnfilledLesson: true,
        msSinceLastProgress: COURSE_POLL_STOP_AFTER_MS,
        msSincePollStart: COURSE_POLL_STOP_AFTER_MS,
      })
    ).toBe(false);
  });

  it("does not stop while content keeps landing", () => {
    // One lesson lands every few minutes: the progress clock keeps resetting,
    // so the poll never hits the no-progress stop even over a long fill.
    expect(
      coursePollInterval({
        hasUnfilledLesson: true,
        msSinceLastProgress: COURSE_POLL_STOP_AFTER_MS - 1,
        msSincePollStart: 40 * 60 * 1000,
      })
    ).toBe(COURSE_POLL_BACKOFF_INTERVAL_MS);
  });
});

describe("courseProgressFingerprint", () => {
  const emptyLesson = { hasContent: false };
  const filledLesson = { hasContent: true };

  it("counts filled lessons against the total", () => {
    expect(
      courseProgressFingerprint([
        { lessons: [filledLesson, filledLesson] },
        { lessons: [emptyLesson] },
      ])
    ).toBe("2/3");
  });

  it("changes when a lesson gains content", () => {
    const before = courseProgressFingerprint([{ lessons: [emptyLesson] }]);
    const after = courseProgressFingerprint([{ lessons: [filledLesson] }]);

    expect(before).not.toBe(after);
  });
});
