import type {
  GuidedExplanationLessonContent,
  GuidedExplanationStep,
} from "@curio/api/domain/course";
import { AnimatePresence, m } from "motion/react";
import { lazy, Suspense, useLayoutEffect, useRef } from "react";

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
      className="bg-muted/25 min-h-56 flex-1 rounded-xl motion-safe:animate-pulse"
    >
      <output className="sr-only">Loading visual…</output>
    </div>
  );
}

function stageContentClass(step: GuidedExplanationStep) {
  return step.visual.kind === "code" || step.visual.kind === "figure"
    ? "flex w-full min-w-0 flex-1 flex-col"
    : "mx-auto flex w-full max-w-5xl min-w-0 flex-1 flex-col";
}

function stageHeaderLabel(
  step: GuidedExplanationStep,
  figureTitle: string | undefined
) {
  if (step.visual.kind === "code") {
    const language = step.visual.language?.trim() ?? "";

    return language === "" ? "Code" : language;
  }

  if (step.visual.kind === "figure") {
    const title = figureTitle?.trim() ?? "";

    return title === "" ? "Figure" : title;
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
    const source = step.visual.source ?? "";

    if (source.trim() === "") {
      return (
        <p className="text-muted-foreground py-6 text-sm">
          No code was provided for this step.
        </p>
      );
    }

    return (
      <Suspense fallback={<GuidedStageLoadingFallback />}>
        <LazyGuidedCodeStage
          focus={step.visual.focus}
          language={guidedCodeLanguageHint(step.visual.language, source)}
          narration={step.narration}
          source={source}
        />
      </Suspense>
    );
  }

  if (step.visual.kind === "figure") {
    if (content.figure === undefined || content.figure.html.trim() === "") {
      return (
        <p className="text-muted-foreground py-6 text-sm">
          This figure is unavailable.
        </p>
      );
    }

    return (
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
  const stageScrollRef = useRef<HTMLDivElement | null>(null);
  const currentStep = steps[stepIndex] ?? steps.at(-1) ?? FALLBACK_STEP;

  useLayoutEffect(() => {
    const container = stageScrollRef.current;

    if (container !== null && stepIndex >= 0) {
      container.scrollTo({ top: 0 });
    }
  }, [stepIndex]);

  if (steps.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
        <p className="text-muted-foreground text-sm">
          This explanation has no steps yet.
        </p>
      </div>
    );
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-none p-6 motion-safe:scroll-smooth"
      ref={stageScrollRef}
    >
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
