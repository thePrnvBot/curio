import type { GuidedExplanationLessonContent } from "@curio/api/domain/course";
import { LazyMotion, domAnimation, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef } from "react";

import { playInteractionCue } from "@/utils/sound";
import { narrationLog } from "@/utils/voice/voice-playback";
import { browserWakeLockSource, holdScreenAwake } from "@/utils/wake-lock";

import { GuidedPlayerControls } from "./guided-explanation-controls";
import { useGuidedExplanationPlayback } from "./guided-explanation-narration";
import { GuidedStage } from "./guided-explanation-stage";
import { GuidedTranscript } from "./guided-explanation-transcript";
import { LessonCompletionControls } from "./lesson-completion-controls";

const INTERACTIVE_TARGET_SELECTOR =
  "input, textarea, select, button, a, summary, dialog, [role='button'], [role='link'], [role='dialog'], [contenteditable='true']";

function shouldHandleKeyboardEvent(eventTarget: EventTarget | null) {
  if (!(eventTarget instanceof HTMLElement)) {
    return true;
  }

  return !(
    eventTarget.isContentEditable ||
    eventTarget.closest(INTERACTIVE_TARGET_SELECTOR) !== null
  );
}

export function GuidedExplanationPlayer(props: {
  content: GuidedExplanationLessonContent;
  completed: boolean;
  courseId: string;
  lessonId: string;
  nextLessonId: string | null;
  nextLessonTitle: string | null;
  onGoToLesson: (lessonId: string | null) => void;
}) {
  const { steps } = props.content;
  const prefersReducedMotion = useReducedMotion() ?? false;

  const {
    goToStep,
    isLastStep,
    isPlaying,
    progressStore,
    replayFromStart,
    sentenceOffset,
    settledSentenceIndex,
    stepIndex,
    transcriptModel,
    togglePlayback,
    voiceLineCounts,
    voicePreferences,
    voiceStatus,
  } = useGuidedExplanationPlayback(steps);

  const previousStepIndexRef = useRef(stepIndex);
  // oxlint-disable-next-line react/refs
  const stepDirection = stepIndex >= previousStepIndexRef.current ? 1 : -1;
  useEffect(() => {
    previousStepIndexRef.current = stepIndex;
  }, [stepIndex]);

  useEffect(() => {
    let release: (() => void) | undefined;

    if (isPlaying && steps.length > 0) {
      release = holdScreenAwake(browserWakeLockSource());
    }

    return () => {
      release?.();
    };
  }, [isPlaying, steps.length]);

  useEffect(() => {
    function handleKeyDown(keyboardEvent: KeyboardEvent) {
      if (steps.length === 0) {
        return;
      }

      if (!shouldHandleKeyboardEvent(keyboardEvent.target)) {
        return;
      }

      if (
        keyboardEvent.metaKey ||
        keyboardEvent.ctrlKey ||
        keyboardEvent.altKey ||
        keyboardEvent.isComposing ||
        keyboardEvent.defaultPrevented
      ) {
        return;
      }

      if (keyboardEvent.repeat) {
        if (
          keyboardEvent.code === "Space" ||
          keyboardEvent.code === "ArrowRight" ||
          keyboardEvent.code === "ArrowLeft"
        ) {
          keyboardEvent.preventDefault();
        }

        return;
      }

      if (keyboardEvent.code === "Space") {
        keyboardEvent.preventDefault();

        if (
          !isPlaying &&
          stepIndex === steps.length - 1 &&
          progressStore.getSnapshot() >= 100
        ) {
          narrationLog("spacebar -> replay");
          playInteractionCue("toggle");
          replayFromStart();

          return;
        }

        togglePlayback("spacebar");

        return;
      }

      if (keyboardEvent.code === "ArrowRight") {
        keyboardEvent.preventDefault();

        if (stepIndex < steps.length - 1) {
          goToStep(stepIndex + 1);
        }

        return;
      }

      if (keyboardEvent.code === "ArrowLeft") {
        keyboardEvent.preventDefault();

        if (stepIndex > 0) {
          goToStep(stepIndex - 1);
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    goToStep,
    isPlaying,
    progressStore,
    replayFromStart,
    stepIndex,
    steps.length,
    togglePlayback,
  ]);

  const handleTogglePlayback = useCallback(() => {
    togglePlayback("button");
  }, [togglePlayback]);

  if (steps.length === 0) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-10 lg:py-12">
        <div className="surface-card p-6 text-center">
          <p className="text-base leading-snug font-medium tracking-tight">
            This explanation has no steps yet
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            The Director didn&apos;t include any narrated steps in this lesson.
          </p>
        </div>
        <LessonCompletionControls
          completed={props.completed}
          courseId={props.courseId}
          lessonId={props.lessonId}
          nextLessonId={props.nextLessonId}
          nextLessonTitle={props.nextLessonTitle}
          onGoToLesson={props.onGoToLesson}
        />
      </div>
    );
  }

  return (
    <LazyMotion features={domAnimation}>
      <div className="grid h-full min-h-0 flex-1 lg:grid-cols-[minmax(300px,380px)_1fr] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
        <GuidedTranscript
          goToStep={goToStep}
          progressStore={progressStore}
          sentenceOffset={sentenceOffset}
          settledSentenceIndex={settledSentenceIndex}
          stepIndex={stepIndex}
          steps={steps}
          transcriptModel={transcriptModel}
        />
        <div className="flex min-h-0 flex-1 flex-col lg:overflow-hidden">
          <GuidedStage
            content={props.content}
            prefersReducedMotion={prefersReducedMotion}
            stepDirection={stepDirection}
            stepIndex={stepIndex}
            steps={steps}
          />
          <GuidedPlayerControls
            completed={props.completed}
            courseId={props.courseId}
            goToStep={goToStep}
            isLastStep={isLastStep}
            isPlaying={isPlaying}
            lessonId={props.lessonId}
            nextLessonId={props.nextLessonId}
            nextLessonTitle={props.nextLessonTitle}
            onGoToLesson={props.onGoToLesson}
            onReplay={replayFromStart}
            onTogglePlayback={handleTogglePlayback}
            prefersReducedMotion={prefersReducedMotion}
            progressStore={progressStore}
            stepIndex={stepIndex}
            steps={steps}
            transcriptSentenceCount={transcriptModel.sentences.length}
            voiceLineCounts={voiceLineCounts}
            voicePreferencesEnabled={voicePreferences.enabled}
            voiceStatus={voiceStatus}
          />
        </div>
      </div>
    </LazyMotion>
  );
}
