import { describe, expect, it } from "vitest";

import type { OpenLessonQueueState } from "./lesson-empty-reason";
import { openLessonEmptyReason } from "./lesson-empty-reason";

function reasonFor(
  queueState: OpenLessonQueueState,
  overrides: { contentIsNull?: boolean; coursePollStalled?: boolean } = {}
): string | null {
  return openLessonEmptyReason({
    contentIsNull: overrides.contentIsNull ?? true,
    coursePollStalled: overrides.coursePollStalled ?? false,
    queueState,
  });
}

describe("openLessonEmptyReason", () => {
  it("stays quiet when the lesson already has content", () => {
    expect(
      openLessonEmptyReason({
        contentIsNull: false,
        coursePollStalled: false,
        queueState: { kind: "queue-failed" },
      })
    ).toBeNull();
  });

  it("says the Director is still writing while a run is queued or live", () => {
    expect(reasonFor({ kind: "attempting" })).toBe("generating");
    expect(reasonFor({ kind: "generating" })).toBe("generating");
  });

  it("offers a retry once queueing the generation failed", () => {
    expect(reasonFor({ kind: "queue-failed" })).toBe("queue-failed");
  });

  it("a queue failure beats a stopped poll", () => {
    expect(
      reasonFor({ kind: "queue-failed" }, { coursePollStalled: true })
    ).toBe("queue-failed");
  });

  it("offers a refresh once the poll has given up", () => {
    expect(reasonFor({ kind: "generating" }, { coursePollStalled: true })).toBe(
      "stalled"
    );
  });

  it("a stopped poll beats a lesson nothing will fill", () => {
    expect(
      reasonFor({ kind: "not-generating" }, { coursePollStalled: true })
    ).toBe("stalled");
  });

  it("suggests a rebuild only for a lesson nothing is scheduled to fill", () => {
    expect(reasonFor({ kind: "not-generating" })).toBe("legacy");
  });
});
