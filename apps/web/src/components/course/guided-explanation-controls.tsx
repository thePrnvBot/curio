import type { GuidedExplanationStep } from "@curio/api/domain/course";
import { Button } from "@curio/ui/components/button";
import { ChapterRail } from "@curio/ui/components/micro/chapter-rail";
import { SignalOrb } from "@curio/ui/components/micro/signal-orb";
import {
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  SkipBackIcon,
  SkipForwardIcon,
} from "lucide-react";
import { useMemo } from "react";

import type { VoiceManagerStatus } from "@/utils/voice/voice-manager";

import {
  playbackControlKind,
  playbackControlLabel,
} from "./guided-explanation-playback";
import { useStepProgress } from "./guided-explanation-progress";
import type { StepProgressStore } from "./guided-explanation-progress";
import { GuidedUpNext } from "./guided-explanation-up-next";

function playbackStatusLabel(control: ReturnType<typeof playbackControlKind>) {
  if (control === "playing") {
    return "Playing";
  }

  if (control === "finished") {
    return "Complete";
  }

  return "Paused";
}

function narrationStatusSuffix(voiceStatus: VoiceManagerStatus) {
  if (voiceStatus.kind === "loading-model") {
    return ` · narration model ${voiceStatus.percent}%`;
  }

  if (voiceStatus.kind === "synthesizing") {
    return " · narrating…";
  }

  return "";
}

function ChapterRailWithProgress({
  activeIndex,
  onSelect,
  progressStore,
  steps,
}: {
  readonly activeIndex: number;
  readonly onSelect: (index: number) => void;
  readonly progressStore: StepProgressStore;
  readonly steps: readonly {
    readonly key: string;
    readonly label: string;
    readonly preview: string;
  }[];
}) {
  const progressPercent = useStepProgress(progressStore);

  return (
    <ChapterRail
      activeIndex={activeIndex}
      onSelect={onSelect}
      progressPercent={progressPercent}
      steps={steps}
    />
  );
}

export function GuidedPlayerControls({
  completed,
  courseId,
  goToStep,
  isLastStep,
  isPlaying,
  lessonId,
  nextLessonId,
  nextLessonTitle,
  onGoToLesson,
  onReplay,
  onTogglePlayback,
  prefersReducedMotion,
  progressStore,
  stepIndex,
  steps,
  transcriptSentenceCount,
  voiceLineCounts,
  voicePreferencesEnabled,
  voiceStatus,
}: {
  readonly completed: boolean;
  readonly courseId: string;
  readonly goToStep: (stepIndex: number) => void;
  readonly isLastStep: boolean;
  readonly isPlaying: boolean;
  readonly lessonId: string;
  readonly nextLessonId: string | null;
  readonly nextLessonTitle: string | null;
  readonly onGoToLesson: (lessonId: string | null) => void;
  readonly onReplay: () => void;
  readonly onTogglePlayback: () => void;
  readonly prefersReducedMotion: boolean;
  readonly progressStore: StepProgressStore;
  readonly stepIndex: number;
  readonly steps: readonly GuidedExplanationStep[];
  readonly transcriptSentenceCount: number;
  readonly voiceLineCounts: number | null;
  readonly voicePreferencesEnabled: boolean;
  readonly voiceStatus: VoiceManagerStatus;
}) {
  const chapterSteps = useMemo(
    () =>
      steps.map((step, chapterIndex) => {
        const narration = step.narration.trim().replaceAll(/\s+/gu, " ");

        const preview =
          narration.length > 140 ? `${narration.slice(0, 139)}…` : narration;

        const fallback = `Step ${chapterIndex + 1}`;

        return {
          key: `guided-step-${chapterIndex}`,
          label: narration === "" ? fallback : preview,
          preview: narration === "" ? fallback : preview,
        };
      }),
    [steps]
  );

  const playbackControl = playbackControlKind({
    isLastStep,
    isPlaying,
    stepProgress: progressStore.getSnapshot(),
  });

  let signalState: "idle" | "listening" | "speaking" | "thinking" = "speaking";

  if (!isPlaying) {
    signalState = "idle";
  } else if (
    voiceStatus.kind === "loading-model" ||
    voiceStatus.kind === "synthesizing"
  ) {
    signalState = "thinking";
  }

  return (
    <>
      <div className="border-border/70 border-t px-6 pt-4 pb-2">
        <div className="mx-auto w-full max-w-5xl">
          <ChapterRailWithProgress
            activeIndex={stepIndex}
            onSelect={goToStep}
            progressStore={progressStore}
            steps={chapterSteps}
          />
        </div>
        <div className="mx-auto mt-3 flex w-full max-w-5xl flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {playbackControl === "finished" ? (
              <Button aria-label="Replay explanation" onClick={onReplay}>
                <RotateCcwIcon className="size-4" aria-hidden="true" />
                <span>{playbackControlLabel(playbackControl)}</span>
              </Button>
            ) : (
              <Button
                aria-label={
                  playbackControl === "playing"
                    ? "Pause explanation"
                    : "Play explanation"
                }
                onClick={onTogglePlayback}
                size="icon-sm"
                variant={isPlaying ? "secondary" : "default"}
              >
                {isPlaying ? (
                  <PauseIcon className="size-4" aria-hidden="true" />
                ) : (
                  <PlayIcon className="size-4" aria-hidden="true" />
                )}
              </Button>
            )}
            <Button
              aria-label="Previous step"
              disabled={stepIndex === 0}
              onClick={() => {
                goToStep(stepIndex - 1);
              }}
              size="icon-sm"
              variant="ghost"
            >
              <SkipBackIcon className="size-4" aria-hidden="true" />
            </Button>
            <Button
              aria-label="Next step"
              disabled={isLastStep}
              onClick={() => {
                goToStep(stepIndex + 1);
              }}
              size="icon-sm"
              variant="ghost"
            >
              <SkipForwardIcon className="size-4" aria-hidden="true" />
            </Button>
            <span className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-1.5 text-xs tabular-nums">
              <SignalOrb state={signalState} />
              {playbackStatusLabel(playbackControl)} · {stepIndex + 1}/
              {steps.length}
              {voicePreferencesEnabled ? (
                <>
                  {narrationStatusSuffix(voiceStatus)}
                  {voiceLineCounts === null
                    ? ""
                    : ` · ${voiceLineCounts}/${transcriptSentenceCount} lines`}
                </>
              ) : null}
            </span>
          </div>
        </div>
      </div>

      <GuidedUpNext
        completed={completed}
        courseId={courseId}
        isLastStep={isLastStep}
        isPlaying={isPlaying}
        lessonId={lessonId}
        nextLessonId={nextLessonId}
        nextLessonTitle={nextLessonTitle}
        onGoToLesson={onGoToLesson}
        prefersReducedMotion={prefersReducedMotion}
        progressStore={progressStore}
      />
    </>
  );
}
