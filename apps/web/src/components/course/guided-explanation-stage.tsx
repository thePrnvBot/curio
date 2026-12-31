import type {
  GuidedExplanationLessonContent,
  GuidedExplanationStep,
} from "@curio/api/domain/course";
import { AnimatePresence, m } from "motion/react";
import { lazy, Suspense } from "react";

import { guidedCodeLanguageHint } from "./guided-explanation-language";
import {
  reducedStageVariants,
  stageVariants,
} from "./guided-explanation-stage-config";
import { GuidedMarkdownStage } from "./guided-markdown-stage";

const LazyGuidedCodeStage = lazy(async () => {
  const module = await import("./guided-explanation-stages");

  return { default: module.GuidedCodeStage };
});

const LazyGuidedFigureStage = lazy(async () => {
  const module = await import("./guided-figure-stage");

  return { default: module.GuidedFigureStage };
});

const FALLBACK_STEP = {
  narration: "",
  visual: { kind: "markdown", source: "" },
} satisfies GuidedExplanationStep;

function GuidedStageLoadingFallback() {
  return (
    <div
      aria-busy="true"
      className="bg-muted/25 min-h-56 flex-1 animate-pulse rounded-xl"
    >
      <output className="sr-only">Loading visual…</output>
    </div>
  );
}

function stageContentClass(step: GuidedExplanationStep) {
  return step.visual.kind === "code" || step.visual.kind === "figure"
    ? "flex w-full flex-1 flex-col"
    : "mx-auto flex w-full max-w-5xl flex-1 flex-col";
}

function stageHeaderLabel(
  step: GuidedExplanationStep,
  figureTitle: string | undefined
) {
  if (step.visual.kind === "code") {
    return step.visual.language ?? "Code";
  }

  if (step.visual.kind === "figure") {
    return figureTitle ?? "Figure";
  }

  return "Notes";
}

function stageKey(step: GuidedExplanationStep, stepIndex: number) {
  if (step.visual.kind === "code") {
    return `code:${step.visual.language ?? ""}`;
  }

  if (step.visual.kind === "figure") {
    return "figure";
  }

  return `step:${stepIndex}`;
}

function stageBody(
  content: GuidedExplanationLessonContent,
  step: GuidedExplanationStep
) {
  if (step.visual.kind === "code") {
    return (
      <Suspense fallback={<GuidedStageLoadingFallback />}>
        <LazyGuidedCodeStage
          focus={step.visual.focus}
          language={guidedCodeLanguageHint(
            step.visual.language,
            step.visual.source ?? ""
          )}
          narration={step.narration}
          source={step.visual.source ?? ""}
        />
      </Suspense>
    );
  }

  if (step.visual.kind === "figure") {
    return content.figure === undefined ? (
      <p className="text-muted-foreground py-6 text-sm">
        This figure is unavailable.
      </p>
    ) : (
      <Suspense fallback={<GuidedStageLoadingFallback />}>
        <LazyGuidedFigureStage
          html={content.figure.html}
          pose={step.visual.pose}
          title={content.figure.title}
        />
      </Suspense>
    );
  }

  return <GuidedMarkdownStage source={step.visual.source ?? ""} />;
}

export function GuidedStage({
  content,
  prefersReducedMotion,
  stepDirection,
  stepIndex,
  steps,
}: {
  readonly content: GuidedExplanationLessonContent;
  readonly prefersReducedMotion: boolean;
  readonly stepDirection: number;
  readonly stepIndex: number;
  readonly steps: readonly GuidedExplanationStep[];
}) {
  const currentStep = steps[stepIndex] ?? steps.at(-1) ?? FALLBACK_STEP;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-none scroll-smooth p-6">
      <div className={stageContentClass(currentStep)}>
        <AnimatePresence custom={stepDirection} initial={false} mode="wait">
          <m.div
            animate="center"
            className="flex flex-1 flex-col"
            custom={stepDirection}
            exit="exit"
            initial="enter"
            key={stageKey(currentStep, stepIndex)}
            variants={
              prefersReducedMotion ? reducedStageVariants : stageVariants
            }
          >
            <div className="flex items-center justify-between py-2.5">
              <p className="text-muted-foreground text-xs font-medium">
                {stageHeaderLabel(currentStep, content.figure?.title)}
              </p>
              <p className="text-muted-foreground text-xs tabular-nums">
                {`${stepIndex + 1}/${steps.length}`}
              </p>
            </div>
            <div className="flex flex-1 flex-col">
              {stageBody(content, currentStep)}
            </div>
          </m.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
