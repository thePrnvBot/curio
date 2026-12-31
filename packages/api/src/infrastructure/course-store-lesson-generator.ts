import { Effect } from "effect";

import { CourseNotFound } from "../domain/course";
import { validateGuidedExplanation } from "../domain/guided-explanation-validation";
import { toStoredLessonContent } from "../domain/lesson-content";
import type { LessonContentToolPayload } from "../domain/lesson-content";
import {
  LESSON_GENERATION_PROMPT_VERSION,
  LESSON_SCHEMA_VERSION,
} from "../domain/prompt-versions";
import type {
  LessonGenerationBrief,
  LessonGenerationSchedule,
  LessonGenerationTarget,
} from "../domain/lesson-generation";
import { LessonGenerationFailed } from "../domain/lesson-generation";
import type { CourseStoreContract } from "../services/course-store";
import type { LessonGeneratorContract } from "../services/lesson-generator";

export interface CourseStoreLessonGeneratorConfig {
  readonly courseStore: CourseStoreContract;
  readonly generateLessonContent: (
    brief: LessonGenerationBrief
  ) => Effect.Effect<LessonContentToolPayload, LessonGenerationFailed>;
}

function mapStoreError(lessonTitle: string) {
  return (cause: unknown) =>
    cause instanceof CourseNotFound
      ? cause
      : new LessonGenerationFailed({ cause, lessonTitle });
}

export function createCourseStoreLessonGenerator(
  config: CourseStoreLessonGeneratorConfig
) {
  const inFlight = new Set<string>();

  const resolveTarget = Effect.fn("lesson-generator.resolveTarget")(function* resolveLessonTarget({
    courseId,
    currentLessonId,
  }: {
    courseId: string;
    currentLessonId: string;
  }) {
    const detail = yield* config.courseStore
      .getCourseStructure({ courseId })
      .pipe(Effect.mapError(mapStoreError("the course outline")));

    const ordered = detail.sections.flatMap((section) =>
      section.lessons.map((lesson) => ({
        ...lesson,
        sectionTitle: section.title,
      }))
    );

    const currentIndex = ordered.findIndex(
      (lesson) => lesson.id === currentLessonId
    );

    if (currentIndex === -1) {
      return { kind: "nothing-ahead" } as const;
    }

    const targetIndex = ordered.findIndex(
      (lesson, index) => index >= currentIndex && !lesson.hasContent
    );

    if (targetIndex === -1) {
      return { kind: "nothing-ahead" } as const;
    }

    const targetLesson = ordered[targetIndex];

    if (targetLesson === undefined) {
      return { kind: "nothing-ahead" } as const;
    }

    const previousLesson = ordered[targetIndex - 1] ?? null;

    const brief: LessonGenerationBrief = {
      courseDescription: detail.course.description,
      courseTitle: detail.course.title,
      outlineLines: ordered.map(
        (lesson, index) =>
          `${index + 1}. [${lesson.sectionTitle}] ${lesson.kind}: "${lesson.title}"`
      ),
      previousLessonTitle: previousLesson?.title ?? null,
      targetKind: targetLesson.kind,
      targetTitle: targetLesson.title,
    };

    return {
      kind: "target",
      target: {
        brief,
        lessonId: targetLesson.id,
        title: targetLesson.title,
      },
    } as const;
  });

  const generateTarget = Effect.fn("lesson-generator.generateTarget")(function* generateLesson(
    target: LessonGenerationTarget,
    scope: { readonly courseId: string }
  ) {
    const payload = yield* config.generateLessonContent(target.brief);

    const content = toStoredLessonContent(payload, {
      promptVersion: LESSON_GENERATION_PROMPT_VERSION,
      schemaVersion: LESSON_SCHEMA_VERSION,
    });

    if (content.kind === "guided-explanation") {
      const issues = validateGuidedExplanation(content);

      if (issues.length > 0) {
        yield* Effect.logWarning(
          "Guided explanation content issues",
          target.title,
          issues
        );
      }
    }

    yield* config.courseStore
      .writeCourseLessonContent({
        content,
        courseId: scope.courseId,
        lessonId: target.lessonId,
        onlyIfEmpty: true,
      })
      .pipe(Effect.mapError(mapStoreError(target.title)));
  });

  return {
    scheduleNextLessonModule: ({ courseId, currentLessonId }) =>
      Effect.gen(function* scheduleNextLessonModule() {
        const resolution = yield* resolveTarget({
          courseId,
          currentLessonId,
        });

        if (resolution.kind !== "target") {
          return resolution;
        }

        const generationKey = courseId;

        if (inFlight.has(generationKey)) {
          return { kind: "already-generating" } as const;
        }

        inFlight.add(generationKey);

        yield* config.courseStore
          .setLessonGenerationFailed({
            courseId,
            failed: false,
            lessonId: resolution.target.lessonId,
          })
          .pipe(
            Effect.mapError(mapStoreError(resolution.target.title)),
            Effect.tapError(() =>
              Effect.sync(() => {
                inFlight.delete(generationKey);
              })
            )
          );

        yield* Effect.forkDetach(
          generateTarget(resolution.target, { courseId }).pipe(
            Effect.tapError((generationError) =>
              Effect.gen(function* recordGenerationFailure() {
                yield* Effect.logError(
                  "Background lesson generation failed",
                  resolution.target.lessonId,
                  generationError
                );

                if (generationError instanceof CourseNotFound) {
                  return;
                }

                yield* config.courseStore
                  .setLessonGenerationFailed({
                    courseId,
                    failed: true,
                    lessonId: resolution.target.lessonId,
                  })
                  .pipe(
                    Effect.catch((recordError) =>
                      Effect.logWarning(
                        "Failed to record lesson generation failure",
                        resolution.target.lessonId,
                        recordError
                      )
                    )
                  );
              })
            ),
            Effect.ignore,
            Effect.ensuring(
              Effect.sync(() => {
                inFlight.delete(generationKey);
              })
            )
          )
        );

        return {
          kind: "scheduled",
          lessonId: resolution.target.lessonId,
          title: resolution.target.title,
        } as const satisfies LessonGenerationSchedule;
      }),
  } satisfies LessonGeneratorContract;
}
