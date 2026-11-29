import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { CourseDetail, CourseLessonKind } from "../domain/course";
import { CourseNotFound } from "../domain/course";
import { toStoredLessonContent } from "../domain/lesson-content";
import { LessonGenerationFailed } from "../domain/lesson-generation";
import type { CourseStoreContract } from "../services/course-store";
import { createCourseStoreLessonGenerator } from "./course-store-lesson-generator";

/* The generator only reads structure and writes content, so the stub
 * contract carries exactly those two methods. */
type StubCourseStore = Pick<
  CourseStoreContract,
  "getCourseStructure" | "writeCourseLessonContent"
>;

function buildStructure(
  sections: readonly {
    readonly id?: string | null;
    readonly title: string;
    readonly lessons: readonly {
      readonly id: string;
      readonly title?: string;
      readonly kind?: CourseLessonKind;
      readonly hasContent?: boolean;
    }[];
  }[]
): CourseDetail {
  return {
    course: {
      completedLessonCount: 0,
      createdAt: "2026-11-01T00:00:00.000Z",
      description: "Traversals from first principles",
      id: "course-1",
      lessonCount: sections.flatMap((s) => s.lessons).length,
      status: "active",
      title: "Graph Algorithms",
      updatedAt: "2026-11-01T00:00:00.000Z",
    },
    sections: sections.map((section) => ({
      id: section.id ?? "section-1",
      lessons: section.lessons.map((lesson) => ({
        completed: false,
        hasContent: lesson.hasContent ?? false,
        id: lesson.id,
        kind: lesson.kind ?? "cards",
        position: section.lessons.indexOf(lesson) + 1,
        title: lesson.title ?? lesson.id,
      })),
      title: section.title,
    })),
  };
}

const lessonContentPayload = {
  cards: [{ body: "Neighbors first.", title: "Breadth-first" }],
  kind: "cards" as const,
};

type ContentEffect = Effect.Effect<
  typeof lessonContentPayload,
  LessonGenerationFailed
>;

function buildGenerator(
  structure: CourseDetail,
  options: {
    readonly generateLessonContent?: () => ContentEffect;
    readonly structureError?: Error;
  } = {}
): {
  readonly generator: ReturnType<typeof createCourseStoreLessonGenerator>;
  readonly getStructureSpy: ReturnType<typeof vi.fn>;
  readonly writeSpy: ReturnType<typeof vi.fn>;
  readonly generateSpy: ReturnType<typeof vi.fn>;
} {
  const getStructureSpy = vi.fn(() =>
    options.structureError === undefined
      ? Effect.succeed(structure)
      : Effect.fail(options.structureError)
  );
  const writeSpy = vi.fn(() =>
    Effect.succeed({
      lessonId: "lesson-1",
      position: 1,
      title: "L",
      written: true,
    })
  );
  const generateSpy = vi.fn(
    options.generateLessonContent ??
      (() => Effect.succeed(lessonContentPayload))
  );
  const generator = createCourseStoreLessonGenerator({
    courseStore: {
      getCourseStructure: getStructureSpy,
      writeCourseLessonContent: writeSpy,
    } as unknown as StubCourseStore as CourseStoreContract,
    generateLessonContent: generateSpy,
  });
  return { generator, getStructureSpy, writeSpy, generateSpy };
}

const scheduleInput = {
  courseId: "course-1",
  currentLessonId: "lesson-1",
  userId: "user-1",
};

describe("createCourseStoreLessonGenerator", () => {
  it("schedules the reader's own lesson when it is still unfilled", async () => {
    const { generator, generateSpy, writeSpy } = buildGenerator(
      buildStructure([{ lessons: [{ id: "lesson-1" }], title: "Foundations" }])
    );

    await expect(
      Effect.runPromise(generator.scheduleNextLessonModule(scheduleInput))
    ).resolves.toEqual({
      kind: "scheduled",
      lessonId: "lesson-1",
      title: "lesson-1",
    });
    // The generation runs on a detached fiber: wait for it to reach the model.
    await vi.waitFor(() => expect(generateSpy).toHaveBeenCalledTimes(1));
    expect(writeSpy.mock.calls[0]?.[0]).toMatchObject({
      lessonId: "lesson-1",
      onlyIfEmpty: true,
    });
  });

  it("scans forward past consecutive filled lessons to a later unfilled one", async () => {
    const structure = buildStructure([
      {
        lessons: [
          { hasContent: true, id: "lesson-1" },
          { hasContent: true, id: "lesson-2" },
          { id: "lesson-3", title: "Shortest paths" },
        ],
        title: "Foundations",
      },
    ]);
    const { generator, generateSpy } = buildGenerator(structure);

    const schedule = await Effect.runPromise(
      generator.scheduleNextLessonModule({
        ...scheduleInput,
        currentLessonId: "lesson-1",
      })
    );

    expect(schedule).toEqual({
      kind: "scheduled",
      lessonId: "lesson-3",
      title: "Shortest paths",
    });

    await vi.waitFor(() => expect(generateSpy).toHaveBeenCalledTimes(1));
    const brief = generateSpy.mock.calls[0]?.[0];
    expect(brief?.previousLessonTitle).toBe("lesson-2");
  });

  it("answers nothing-ahead when every lesson at or after the reader is filled", async () => {
    const { generator, generateSpy } = buildGenerator(
      buildStructure([
        {
          lessons: [
            { hasContent: true, id: "lesson-1" },
            { hasContent: true, id: "lesson-2" },
          ],
          title: "Foundations",
        },
      ])
    );

    await expect(
      Effect.runPromise(
        generator.scheduleNextLessonModule({
          ...scheduleInput,
          currentLessonId: "lesson-1",
        })
      )
    ).resolves.toEqual({ kind: "nothing-ahead" });
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it("answers nothing-ahead for a lesson the course does not contain", async () => {
    const { generator, getStructureSpy, generateSpy } = buildGenerator(
      buildStructure([{ lessons: [{ id: "lesson-1" }], title: "Foundations" }])
    );

    await expect(
      Effect.runPromise(
        generator.scheduleNextLessonModule({
          ...scheduleInput,
          currentLessonId: "lesson-elsewhere",
        })
      )
    ).resolves.toEqual({ kind: "nothing-ahead" });
    expect(getStructureSpy).toHaveBeenCalledTimes(1);
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it("numbers the outline in stored order, including unsectioned lessons", async () => {
    const structure = buildStructure([
      {
        id: null,
        lessons: [{ id: "legacy-1", kind: "video", title: "Old intro" }],
        title: "Graph Algorithms",
      },
      {
        id: "section-2",
        lessons: [
          { id: "lesson-2", kind: "recap", title: "Recap drills" },
          {
            id: "lesson-3",
            kind: "guided-explanation",
            title: "Dijkstra walk",
          },
        ],
        title: "Techniques",
      },
    ]);
    const { generator, generateSpy } = buildGenerator(structure);

    await Effect.runPromise(
      generator.scheduleNextLessonModule({
        ...scheduleInput,
        currentLessonId: "lesson-3",
      })
    );

    await vi.waitFor(() => expect(generateSpy).toHaveBeenCalledTimes(1));
    const brief = generateSpy.mock.calls[0]?.[0];
    expect(brief?.courseTitle).toBe("Graph Algorithms");
    expect(brief?.courseDescription).toBe("Traversals from first principles");
    expect(brief?.targetKind).toBe("guided-explanation");
    expect(brief?.targetTitle).toBe("Dijkstra walk");
    expect(brief?.previousLessonTitle).toBe("Recap drills");
    expect(brief?.outlineLines).toEqual([
      '1. [Graph Algorithms] video: "Old intro"',
      '2. [Techniques] recap: "Recap drills"',
      '3. [Techniques] guided-explanation: "Dijkstra walk"',
    ]);
  });

  it("keeps CourseNotFound on its own failure channel", async () => {
    const generatorWithNotFound = createCourseStoreLessonGenerator({
      courseStore: {
        getCourseStructure: () =>
          Effect.fail(new CourseNotFound({ courseId: "course-1" })),
        writeCourseLessonContent: () => Effect.void,
      } as unknown as CourseStoreContract,
      generateLessonContent: () => Effect.succeed(lessonContentPayload),
    });

    const outcome = await Effect.runPromise(
      Effect.result(
        generatorWithNotFound.scheduleNextLessonModule(scheduleInput)
      )
    );

    expect(outcome._tag).toBe("Failure");
    expect(
      outcome._tag === "Failure" && outcome.failure instanceof CourseNotFound
    ).toBe(true);
  });

  it("wraps other store failures in LessonGenerationFailed", async () => {
    const structureError = new Error("connection refused");
    const { generator } = buildGenerator(buildStructure([]), {
      structureError,
    });

    const outcome = await Effect.runPromise(
      Effect.result(generator.scheduleNextLessonModule(scheduleInput))
    );

    expect(outcome._tag).toBe("Failure");
    if (outcome._tag === "Failure") {
      const { failure } = outcome;
      expect(failure instanceof LessonGenerationFailed).toBe(true);
      if (failure instanceof LessonGenerationFailed) {
        expect(failure.cause).toBe(structureError);
        expect(failure.lessonTitle).toBe("the course outline");
      }
    }
  });

  it("writes generated content conditionally with onlyIfEmpty", async () => {
    const { generator, writeSpy } = buildGenerator(
      buildStructure([{ lessons: [{ id: "lesson-1" }], title: "Foundations" }])
    );

    await Effect.runPromise(generator.scheduleNextLessonModule(scheduleInput));
    await vi.waitFor(() => expect(writeSpy).toHaveBeenCalledTimes(1));

    expect(writeSpy.mock.calls[0]?.[0]).toEqual({
      content: toStoredLessonContent(lessonContentPayload),
      courseId: "course-1",
      lessonId: "lesson-1",
      onlyIfEmpty: true,
      userId: "user-1",
    });
  });

  it("deduplicates concurrent generation per user and course", async () => {
    const releases: ((effect: ContentEffect) => void)[] = [];
    const gate = Effect.callback<
      typeof lessonContentPayload,
      LessonGenerationFailed
    >((resume) => {
      releases.push(resume);
    });
    const structure = buildStructure([
      {
        lessons: [{ id: "lesson-1" }],
        title: "Foundations",
      },
    ]);
    const { generator, generateSpy } = buildGenerator(structure, {
      generateLessonContent: () => gate,
    });

    await expect(
      Effect.runPromise(generator.scheduleNextLessonModule(scheduleInput))
    ).resolves.toMatchObject({ kind: "scheduled" });

    // A second reader while the model is still writing must not fan out work.
    await expect(
      Effect.runPromise(generator.scheduleNextLessonModule(scheduleInput))
    ).resolves.toEqual({ kind: "already-generating" });
    expect(generateSpy).not.toHaveBeenCalled();

    // The slot is scoped per user and course, not globally.
    await expect(
      Effect.runPromise(
        generator.scheduleNextLessonModule({
          ...scheduleInput,
          courseId: "course-2",
        })
      )
    ).resolves.toMatchObject({ kind: "scheduled" });
    await vi.waitFor(() => expect(generateSpy).toHaveBeenCalledTimes(2));

    // Let both generations finish: the slots must be released again.
    releases[0]?.(Effect.succeed(lessonContentPayload));
    releases[1]?.(Effect.succeed(lessonContentPayload));
    await vi.waitFor(() =>
      expect(
        Effect.runPromise(generator.scheduleNextLessonModule(scheduleInput))
      ).resolves.toMatchObject({ kind: "scheduled" })
    );
  });

  it("frees the in-flight slot when generation fails", async () => {
    const structure = buildStructure([
      { lessons: [{ id: "lesson-1" }], title: "Foundations" },
    ]);
    const { generator, writeSpy } = buildGenerator(structure, {
      generateLessonContent: () =>
        Effect.fail(
          new LessonGenerationFailed({
            cause: new Error("model offline"),
            lessonTitle: "lesson-1",
          })
        ),
    });

    await expect(
      Effect.runPromise(generator.scheduleNextLessonModule(scheduleInput))
    ).resolves.toMatchObject({ kind: "scheduled" });

    // The detached fiber fails and clears its own slot; nothing is written.
    await vi.waitFor(() =>
      expect(
        Effect.runPromise(generator.scheduleNextLessonModule(scheduleInput))
      ).resolves.toMatchObject({ kind: "scheduled" })
    );
    expect(writeSpy).not.toHaveBeenCalled();
  });
});
