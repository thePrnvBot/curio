import { GUIDED_FIGURE_EXAMPLE } from "@curio/api/infrastructure/anatomy-figure-guide";
import { Button } from "@curio/ui/components/button";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import type { ReactElement } from "react";

const GuidedFigureStage = lazy(() =>
  import("./course/guided-figure-stage").then((module) => ({
    default: module.GuidedFigureStage,
  }))
);

const DEMO_PROMPT = "How a simple machine moves";
const DEMO_STEP_DURATION_MS = 3600;

const DEMO_STEPS = [
  {
    narration: "The block starts on the left side of its guide.",
    pose: "left",
  },
  {
    narration: "A force moves it along the rail to the right.",
    pose: "right",
  },
  {
    narration: "When the force is removed, it settles at the center.",
    pose: "centre",
  },
] as const;

function playbackLabel(isPlaying: boolean, isFinished: boolean): string {
  if (isPlaying) {
    return "Pause preview";
  }
  if (isFinished) {
    return "Replay preview";
  }
  return "Play preview";
}

function PlaybackIcon({
  isFinished,
  isPlaying,
}: {
  isFinished: boolean;
  isPlaying: boolean;
}): ReactElement {
  if (isPlaying) {
    return <PauseIcon aria-hidden="true" />;
  }
  if (isFinished) {
    return <RotateCcwIcon aria-hidden="true" />;
  }
  return <PlayIcon aria-hidden="true" />;
}

function playbackButtonText(isPlaying: boolean, isFinished: boolean): string {
  if (isPlaying) {
    return "Pause";
  }
  if (isFinished) {
    return "Replay";
  }
  return "Play preview";
}

export function LandingGuidedPreview({
  onStartCourse,
}: {
  onStartCourse: (prompt: string) => void;
}): ReactElement {
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const isFinished = stepIndex === DEMO_STEPS.length - 1 && !isPlaying;
  const activeStep = DEMO_STEPS[stepIndex] ?? DEMO_STEPS[0];

  useEffect(() => {
    if (!isPlaying) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (stepIndex >= DEMO_STEPS.length - 1) {
        setIsPlaying(false);
      } else {
        setStepIndex((current) => current + 1);
      }
    }, DEMO_STEP_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [isPlaying, stepIndex]);

  function startOrPausePreview(): void {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (isFinished) {
      setStepIndex(0);
    }
    setIsPlaying(true);
  }

  function selectStep(nextStep: number): void {
    const boundedStep = Math.max(0, Math.min(nextStep, DEMO_STEPS.length - 1));
    setStepIndex(boundedStep);
    setIsPlaying(false);
  }

  return (
    <section
      aria-labelledby="guided-preview-title"
      className="mx-auto max-w-6xl px-6 py-20 sm:py-24"
    >
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.65fr)] lg:items-stretch">
        <div className="surface-card bg-muted/15 flex min-h-72 items-center justify-center overflow-hidden p-3 sm:min-h-96 sm:p-5">
          <Suspense
            fallback={
              <div
                aria-busy="true"
                className="bg-muted/40 min-h-64 w-full animate-pulse rounded-xl"
              />
            }
          >
            <GuidedFigureStage
              html={GUIDED_FIGURE_EXAMPLE}
              pose={activeStep.pose}
              title="A block moving along a guide"
            />
          </Suspense>
        </div>

        <div className="flex flex-col justify-center py-2 lg:py-6">
          <h2
            className="text-[26px] leading-[1.15] font-semibold tracking-[-0.03em] text-balance sm:text-[30px]"
            id="guided-preview-title"
          >
            Watch an idea move.
          </h2>
          <p className="text-muted-foreground mt-3 max-w-md text-sm leading-6">
            Curio pairs each lesson step with a visual that follows along.
          </p>

          <output
            aria-atomic="true"
            aria-live="polite"
            className="mt-8 min-h-14 text-[17px] leading-7 font-medium text-pretty"
          >
            {activeStep.narration}
          </output>
          <progress
            aria-label="Preview progress"
            className="accent-brand mt-5 block h-1 w-full"
            max={DEMO_STEPS.length}
            value={stepIndex + 1}
          />

          <div className="mt-6 flex items-center gap-2">
            <Button
              aria-label="Previous step"
              disabled={stepIndex === 0}
              onClick={() => selectStep(stepIndex - 1)}
              size="icon-sm"
              variant="outline"
            >
              <ArrowLeftIcon aria-hidden="true" />
            </Button>
            <Button
              aria-label={playbackLabel(isPlaying, isFinished)}
              onClick={startOrPausePreview}
              size="sm"
            >
              <PlaybackIcon isFinished={isFinished} isPlaying={isPlaying} />
              {playbackButtonText(isPlaying, isFinished)}
            </Button>
            <Button
              aria-label="Next step"
              disabled={stepIndex === DEMO_STEPS.length - 1}
              onClick={() => selectStep(stepIndex + 1)}
              size="icon-sm"
              variant="outline"
            >
              <ArrowRightIcon aria-hidden="true" />
            </Button>
            <span className="text-muted-foreground ml-auto font-mono text-xs tabular-nums">
              {stepIndex + 1}/{DEMO_STEPS.length}
            </span>
          </div>

          <button
            className="focus-visible:ring-ring hover:text-brand mt-7 w-fit rounded-sm text-sm font-medium underline-offset-4 transition-colors outline-none focus-visible:underline focus-visible:ring-2"
            onClick={() => onStartCourse(DEMO_PROMPT)}
            type="button"
          >
            Start a course like this
            <ArrowRightIcon
              aria-hidden="true"
              className="ml-1 inline size-3.5"
            />
          </button>
        </div>
      </div>
    </section>
  );
}
