import type { CourseLessonKind } from "@curio/api/domain/course";

export interface LessonLike {
  readonly id: string;
  readonly kind: CourseLessonKind;
  readonly title: string;
  readonly position: number;
  readonly completed: boolean;
  readonly generationFailed: boolean;
  readonly hasContent: boolean;
}

export interface CourseSidebarSection {
  readonly id?: string | null;
  readonly lessons: readonly LessonLike[];
  readonly title: string;
}

export interface CourseSummary {
  readonly completedLessonCount: number;
  readonly lessonCount: number;
  readonly title: string;
}

const LESSON_KIND_LABELS: Record<CourseLessonKind, string> = {
  video: "Video",
  cards: "Cards",
  animation: "Animation",
  recap: "Recap",
  "guided-explanation": "Guided explanation",
};

export const EMPTY_SECTIONS: readonly CourseSidebarSection[] = [];

export function lessonKindLabel(kind: CourseLessonKind) {
  return LESSON_KIND_LABELS[kind];
}

export function pickInitialLesson(
  sections: readonly { lessons: readonly LessonLike[] }[]
) {
  const allLessons = sections.flatMap((section) => section.lessons);
  const firstIncomplete = allLessons.find((lesson) => !lesson.completed);

  return firstIncomplete?.id ?? allLessons.at(-1)?.id ?? null;
}

export function lessonScreenReaderStatus(lesson: LessonLike) {
  if (lesson.completed) {
    return "Completed";
  }

  if (!lesson.hasContent) {
    return lesson.generationFailed ? "Generation failed" : "Queued";
  }

  return "";
}
