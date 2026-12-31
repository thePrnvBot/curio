import type { CourseLessonKind, LessonContent } from "@curio/api/domain/course";
import { Button } from "@curio/ui/components/button";
import { LoaderCircleIcon } from "lucide-react";

import { LessonContentSkeleton } from "@/components/course/course-page-skeletons";
import { GuidedExplanationPlayer } from "@/components/course/guided-explanation-player";
import { LessonCompletionControls } from "@/components/course/lesson-completion-controls";
import { LessonContentView } from "@/components/course/lesson-content-views";
import type { LessonEmptyState } from "@/components/course/lesson-content-views";

import { lessonKindLabel } from "./course-lesson-model";
import type { LessonLike } from "./course-lesson-model";

interface LessonData {
  readonly completed: boolean;
  readonly content: LessonContent | null;
  readonly id: string;
  readonly kind: CourseLessonKind;
  readonly position: number;
  readonly title: string;
}

export function LessonMainContent({
  courseId,
  coursePollStalled,
  emptyState,
  goToLesson,
  lessonData,
  lessonIsError,
  lessonIsPending,
  nextLesson,
  onRefreshCourse,
  onRetryLesson,
  selectedLessonId,
}: {
  courseId: string;
  coursePollStalled: boolean;
  emptyState?: LessonEmptyState | undefined;
  goToLesson: (lessonId: string | null) => void;
  lessonData: LessonData | undefined;
  lessonIsError: boolean;
  lessonIsPending: boolean;
  nextLesson: LessonLike | undefined;
  onRefreshCourse: () => void;
  onRetryLesson: () => void;
  selectedLessonId: string | null;
}) {
  if (lessonIsError) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
        <p className="text-sm font-medium">Could not load this lesson</p>
        <p className="text-muted-foreground text-xs">
          The lesson may still be generating. Try again in a moment.
        </p>
        <button
          className="border-border hover:bg-muted focus-visible:ring-ring rounded-md border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
          onClick={onRetryLesson}
          type="button"
        >
          Retry
        </button>
      </div>
    );
  }

  if (selectedLessonId === null) {
    if (coursePollStalled) {
      return (
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
          <p className="text-sm font-medium">No lessons have arrived yet</p>
          <p className="text-muted-foreground text-xs">
            Automatic checking has stopped. Refresh to look for newly generated
            lessons.
          </p>
          <Button onClick={onRefreshCourse} size="sm" variant="outline">
            Refresh now
          </Button>
        </div>
      );
    }

    return (
      <output className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
        <LoaderCircleIcon
          aria-hidden="true"
          className="text-muted-foreground size-5 animate-spin"
        />
        <p className="text-sm font-medium">Lessons are being prepared</p>
        <p className="text-muted-foreground text-xs">
          The Director is filling this course. It will appear here shortly.
        </p>
      </output>
    );
  }

  if (lessonIsPending || lessonData === undefined) {
    return (
      <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-10 lg:py-12">
        <LessonContentSkeleton />
      </div>
    );
  }

  if (
    lessonData.kind === "guided-explanation" &&
    lessonData.content !== null &&
    lessonData.content.kind === "guided-explanation"
  ) {
    return (
      <GuidedExplanationPlayer
        completed={lessonData.completed}
        content={lessonData.content}
        courseId={courseId}
        key={lessonData.id}
        lessonId={lessonData.id}
        nextLessonId={nextLesson?.id ?? null}
        nextLessonTitle={nextLesson?.title ?? null}
        onGoToLesson={goToLesson}
      />
    );
  }

  return (
    <div
      className="mx-auto w-full max-w-3xl flex-1 px-6 py-10 lg:py-12"
      key={lessonData.id}
    >
      <article>
        <header className="mb-8">
          <p className="section-label mb-2.5">
            {lessonKindLabel(lessonData.kind)} · Lesson {lessonData.position}
          </p>
          <h2 className="text-3xl leading-tight font-semibold text-balance">
            {lessonData.title}
          </h2>
        </header>
        <LessonContentView emptyState={emptyState} lesson={lessonData} />
        <LessonCompletionControls
          completed={lessonData.completed}
          courseId={courseId}
          lessonId={lessonData.id}
          nextLessonId={nextLesson?.id ?? null}
          nextLessonTitle={nextLesson?.title ?? null}
          onGoToLesson={goToLesson}
        />
      </article>
    </div>
  );
}
