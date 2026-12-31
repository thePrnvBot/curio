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

const INTERACTIVE_TARGET_SELECTOR =
  "input, textarea, select, button, a, summary, [role='button'], [role='link'], [contenteditable='true']";

function shouldHandleKeyboardEvent(
  eventTarget: EventTarget | null,
  player: HTMLDivElement | null
) {
  if (!(eventTarget instanceof HTMLElement)) {
    return true;
  }

  if (
    eventTarget !== document.body &&
    player !== null &&
    !player.contains(eventTarget)
  ) {
    return false;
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

    if (isPlaying) {
      release = holdScreenAwake(browserWakeLockSource());
    }

    return () => {
      release?.();
    };
  }, [isPlaying]);

  const playerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handleKeyDown(keyboardEvent: KeyboardEvent) {
      if (
        keyboardEvent.metaKey ||
        keyboardEvent.ctrlKey ||
        keyboardEvent.altKey
      ) {
        return;
      }

      if (
        !shouldHandleKeyboardEvent(keyboardEvent.target, playerRef.current)
      ) {
        return;
      }

      if (keyboardEvent.code === "Space") {
        keyboardEvent.preventDefault();

        if (!isPlaying && stepIndex === steps.length - 1) {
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
        goToStep(stepIndex + 1);

        return;
      }

      if (keyboardEvent.code === "ArrowLeft") {
        keyboardEvent.preventDefault();
        goToStep(stepIndex - 1);
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    goToStep,
    isPlaying,
    replayFromStart,
    stepIndex,
    steps.length,
    togglePlayback,
  ]);

  const handleTogglePlayback = useCallback(() => {
    togglePlayback("button");
  }, [togglePlayback]);

  return (
    <LazyMotion features={domAnimation}>
      <div
        className="grid h-full min-h-0 flex-1 lg:grid-cols-[minmax(300px,380px)_1fr] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden"
        ref={playerRef}
      >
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
