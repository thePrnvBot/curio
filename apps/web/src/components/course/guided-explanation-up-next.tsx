import { AnimatePresence, m } from "motion/react";
import { useCallback } from "react";

import { showUpNextBlock } from "./guided-explanation-playback";
import {
  useStepProgressSelector,
} from "./guided-explanation-progress";
import type { StepProgressStore } from "./guided-explanation-progress";
import { LessonCompletionControls } from "./lesson-completion-controls";

export function GuidedUpNext({
  completed,
  courseId,
  isLastStep,
  isPlaying,
  lessonId,
  nextLessonId,
  nextLessonTitle,
  onGoToLesson,
  prefersReducedMotion,
  progressStore,
}: {
  readonly completed: boolean;
  readonly courseId: string;
  readonly isLastStep: boolean;
  readonly isPlaying: boolean;
  readonly lessonId: string;
  readonly nextLessonId: string | null;
  readonly nextLessonTitle: string | null;
  readonly onGoToLesson: (lessonId: string | null) => void;
  readonly prefersReducedMotion: boolean;
  readonly progressStore: StepProgressStore;
}) {
  const selectShowUpNext = useCallback(
    (stepProgress: number) =>
      showUpNextBlock({ isLastStep, isPlaying, stepProgress }),
    [isLastStep, isPlaying]
  );

  const showUpNext = useStepProgressSelector(progressStore, selectShowUpNext);

  return (
    <AnimatePresence initial={false}>
      {showUpNext ? (
        <m.div
          animate={{ opacity: 1, y: 0 }}
          className="overflow-hidden"
          exit={{ opacity: 0, y: 16 }}
          initial={{ opacity: 0, y: 16 }}
          transition={
            prefersReducedMotion
              ? { duration: 0.01 }
              : { delay: 0.1, duration: 0.5, ease: "easeOut" }
          }
        >
          <div className="mx-auto w-full max-w-5xl px-6 pb-6">
            <LessonCompletionControls
              className="mt-2"
              completed={completed}
              courseId={courseId}
              lessonId={lessonId}
              nextLessonId={nextLessonId}
              nextLessonTitle={nextLessonTitle}
              onGoToLesson={onGoToLesson}
            />
          </div>
        </m.div>
      ) : null}
    </AnimatePresence>
  );
}
