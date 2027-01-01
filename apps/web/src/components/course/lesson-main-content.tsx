import type { CourseLessonKind, LessonContent } from "@curio/api/domain/course";
import { Button } from "@curio/ui/components/button";
import { LoaderCircleIcon } from "lucide-react";
import { useEffect, useRef } from "react";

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
  lessonIsRetrying,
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
  lessonIsRetrying: boolean;
  nextLesson: LessonLike | undefined;
  onRefreshCourse: () => void;
  onRetryLesson: () => void;
  selectedLessonId: string | null;
}) {
  const retryButtonRef = useRef<HTMLButtonElement | null>(null);
  const wasRetryingRef = useRef(lessonIsRetrying);

  useEffect(() => {
    if (wasRetryingRef.current && !lessonIsRetrying) {
      retryButtonRef.current?.focus();
    }

    wasRetryingRef.current = lessonIsRetrying;
  }, [lessonIsRetrying]);

  if (selectedLessonId === null) {
    if (coursePollStalled) {
      return (
        <output className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
          <p className="text-base leading-snug font-medium">
            No lessons have arrived yet
          </p>
          <p className="text-muted-foreground text-sm">
            Automatic checking has stopped. Refresh to look for newly generated
            lessons.
          </p>
          <Button onClick={onRefreshCourse} variant="outline">
            Refresh now
          </Button>
        </output>
      );
    }

    return (
      <output className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
        <LoaderCircleIcon
          aria-hidden="true"
          className="text-muted-foreground size-5 motion-safe:animate-spin"
        />
        <p className="text-base leading-snug font-medium">
          Lessons are being prepared
        </p>
        <p className="text-muted-foreground text-sm">
          The Director is filling this course. It will appear here shortly.
        </p>
      </output>
    );
  }

  if (lessonData === undefined && lessonIsError) {
    return (
      <div
        className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center"
        role="alert"
      >
        <p className="text-base leading-snug font-medium">
          Could not load this lesson
        </p>
        <p className="text-muted-foreground text-sm">
          The lesson may still be generating. Try again in a moment.
        </p>
        <Button
          aria-busy={lessonIsRetrying}
          disabled={lessonIsRetrying}
          onClick={onRetryLesson}
          ref={retryButtonRef}
          variant="outline"
        >
          {lessonIsRetrying ? "Retrying…" : "Retry"}
        </Button>
      </div>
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
          <h2 className="text-3xl leading-tight font-medium tracking-tight text-balance wrap-anywhere sm:text-4xl">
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
