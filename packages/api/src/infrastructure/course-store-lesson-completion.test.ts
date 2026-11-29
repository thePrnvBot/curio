import { Effect, Option } from "effect";
import { describe, expect, it, vi } from "vitest";

import { CourseNotFound } from "../domain/course";
import type { CourseSummary, LessonCompletionResult } from "../domain/course";
import { CourseOperationFailed } from "../domain/course-operation-failed";
import type { CourseStoreContract } from "../services/course-store";
import { createCourseStoreLessonCompletion } from "./course-store-lesson-completion";

/* The completion flow only reads the completion result and mints badges. */
type StubCourseStore = Pick<
  CourseStoreContract,
  "completeLesson" | "awardBadge"
>;

const courseSummary: CourseSummary = {
  completedLessonCount: 3,
  createdAt: "2026-11-01T00:00:00.000Z",
  description: "Everyday version control",
  id: "course-1",
  lessonCount: 3,
  status: "completed",
  title: "Learn Git",
  updatedAt: "2026-11-05T00:00:00.000Z",
};

function completionResult(
  overrides: Partial<LessonCompletionResult>
): LessonCompletionResult {
  return {
    course: courseSummary,
    courseCompleted: true,
    newlyCompleted: true,
    ...overrides,
  };
}

function buildCompletionStore(completion: LessonCompletionResult): {
  readonly completionService: ReturnType<
    typeof createCourseStoreLessonCompletion
  >;
  readonly awardBadgeSpy: ReturnType<typeof vi.fn>;
} {
  const awardBadgeSpy = vi.fn(() =>
    Effect.succeed({
      courseId: "course-1",
      earnedAt: "2026-11-05T00:00:00.000Z",
      id: "badge-1",
      label: "Learn Git",
    })
  );
  const completionService = createCourseStoreLessonCompletion({
    courseStore: {
      completeLesson: () => Effect.succeed(completion),
      awardBadge: awardBadgeSpy,
    } as unknown as StubCourseStore as CourseStoreContract,
  });
  return { completionService, awardBadgeSpy };
}

const completionInput = {
  courseId: "course-1",
  lessonId: "lesson-3",
  userId: "user-1",
};

describe("createCourseStoreLessonCompletion", () => {
  it("awards the badge exactly when the completion lands the last lesson", async () => {
    const { completionService, awardBadgeSpy } = buildCompletionStore(
      completionResult({})
    );

    const result = await Effect.runPromise(
      completionService.completeLesson(completionInput)
    );

    expect(Option.isSome(result.awardedBadge)).toBe(true);
    expect(Option.getOrNull(result.awardedBadge)).toEqual({
      courseId: "course-1",
      earnedAt: "2026-11-05T00:00:00.000Z",
      id: "badge-1",
      label: "Learn Git",
    });
    expect(awardBadgeSpy).toHaveBeenCalledTimes(1);
    expect(awardBadgeSpy.mock.calls[0]?.[0]).toEqual({
      courseId: "course-1",
      label: "Learn Git",
      userId: "user-1",
    });
  });

  it("does not award a badge before the last lesson lands", async () => {
    const { completionService, awardBadgeSpy } = buildCompletionStore(
      completionResult({ courseCompleted: false })
    );

    const result = await Effect.runPromise(
      completionService.completeLesson(completionInput)
    );

    expect(Option.isNone(result.awardedBadge)).toBe(true);
    expect(awardBadgeSpy).not.toHaveBeenCalled();
  });

  it("does not re-award when the lesson was already completed", async () => {
    const { completionService, awardBadgeSpy } = buildCompletionStore(
      completionResult({ newlyCompleted: false })
    );

    const result = await Effect.runPromise(
      completionService.completeLesson(completionInput)
    );

    expect(Option.isNone(result.awardedBadge)).toBe(true);
    expect(awardBadgeSpy).not.toHaveBeenCalled();
  });

  it("echoes the store's completion result unchanged", async () => {
    const storeCompletion = completionResult({});
    const { completionService } = buildCompletionStore(storeCompletion);

    const result = await Effect.runPromise(
      completionService.completeLesson(completionInput)
    );

    expect(result.completion).toBe(storeCompletion);
  });

  it("fails with the store's completion failure before touching badges", async () => {
    const awardBadgeSpy = vi.fn(() => Effect.void);
    const completion = createCourseStoreLessonCompletion({
      courseStore: {
        completeLesson: () =>
          Effect.fail(new CourseNotFound({ courseId: "course-1" })),
        awardBadge: awardBadgeSpy,
      } as unknown as CourseStoreContract,
    });

    const outcome = await Effect.runPromise(
      Effect.result(completion.completeLesson(completionInput))
    );

    expect(outcome._tag).toBe("Failure");
    expect(
      outcome._tag === "Failure" && outcome.failure instanceof CourseNotFound
    ).toBe(true);
    expect(awardBadgeSpy).not.toHaveBeenCalled();
  });

  it("surfaces badge awarding failures instead of swallowing them", async () => {
    const awardFailure = new CourseOperationFailed({
      cause: new Error("badge insert failed"),
      operation: "awardBadge",
    });
    const completion = createCourseStoreLessonCompletion({
      courseStore: {
        completeLesson: () => Effect.succeed(completionResult({})),
        awardBadge: () => Effect.fail(awardFailure),
      } as unknown as CourseStoreContract,
    });

    const outcome = await Effect.runPromise(
      Effect.result(completion.completeLesson(completionInput))
    );

    expect(outcome._tag).toBe("Failure");
    expect(outcome._tag === "Failure" && outcome.failure === awardFailure).toBe(
      true
    );
  });
});
