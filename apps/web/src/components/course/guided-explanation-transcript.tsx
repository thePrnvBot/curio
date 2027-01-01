import type { GuidedExplanationStep } from "@curio/api/domain/course";
import { ArrowLeftIcon, ChevronRightIcon } from "lucide-react";
import { memo, useEffect, useMemo, useRef } from "react";

import { useStepProgress } from "./guided-explanation-progress";
import type { StepProgressStore } from "./guided-explanation-progress";
import {
  buildTranscriptModules,
  EMPTY_TRANSCRIPT_MODULE,
} from "./guided-explanation-transcript-model";
import type {
  TranscriptModel,
  TranscriptSentence,
} from "./guided-explanation-transcript-model";
import { activeNarrationPosition } from "./guided-explanation-words";

function transcriptSentenceClass(isPast: boolean, isActive: boolean) {
  if (isActive) {
    return "text-foreground wrap-anywhere cursor-pointer [box-decoration-break:clone] transition-colors duration-200";
  }

  return isPast
    ? "text-foreground/70 wrap-anywhere cursor-pointer [box-decoration-break:clone] transition-colors duration-200 hover:text-foreground/90"
    : "text-foreground/60 wrap-anywhere cursor-pointer [box-decoration-break:clone] transition-colors duration-200 hover:text-foreground/80";
}

const ACTIVE_TRANSCRIPT_WORD_CLASS =
  "bg-brand/10 text-foreground -mx-0.5 rounded-sm px-0.5 font-medium [box-decoration-break:clone] transition-colors duration-200";

function splitAroundActiveWord(
  sentence: TranscriptSentence,
  activeWordIndex: number | null
) {
  const indexInSentence =
    activeWordIndex === null ? -1 : activeWordIndex - sentence.startWordIndex;

  if (indexInSentence < 0 || indexInSentence >= sentence.words.length) {
    return { active: null, after: "", before: sentence.text };
  }

  return {
    active: sentence.words[indexInSentence] ?? null,
    after: sentence.words.slice(indexInSentence + 1).join(" "),
    before: sentence.words.slice(0, indexInSentence).join(" "),
  };
}

const TranscriptSentenceButton = memo(
  ({
    activeWordIndex,
    goToStep,
    isActive,
    isPast,
    sentence,
    sentenceRefIndex,
  }: {
    readonly activeWordIndex: number | null;
    readonly goToStep: (stepIndex: number) => void;
    readonly isActive: boolean;
    readonly isPast: boolean;
    readonly sentence: TranscriptSentence;
    readonly sentenceRefIndex: number;
  }) => {
    const { active, after, before } = splitAroundActiveWord(
      sentence,
      isActive ? activeWordIndex : null
    );

    return (
      <span>
        <button
          aria-current={isActive || undefined}
          className={`${transcriptSentenceClass(isPast, isActive)} inline`}
          data-transcript-sentence={sentenceRefIndex}
          onClick={() => {
            goToStep(sentence.stepIndex);
          }}
          onKeyDown={(sentenceClickEvent) => {
            if (
              sentenceClickEvent.key === "Enter" ||
              sentenceClickEvent.key === " "
            ) {
              sentenceClickEvent.preventDefault();
              goToStep(sentence.stepIndex);
            }
          }}
          tabIndex={-1}
          type="button"
        >
          {before}
          {before === "" ? null : " "}
          {active === null ? null : (
            <span className={ACTIVE_TRANSCRIPT_WORD_CLASS}>{active}</span>
          )}
          {after === "" ? null : ` ${after}`}
        </button>{" "}
      </span>
    );
  }
);

TranscriptSentenceButton.displayName = "TranscriptSentenceButton";

export function GuidedTranscript({
  goToStep,
  progressStore,
  sentenceOffset,
  settledSentenceIndex,
  stepIndex,
  steps,
  transcriptModel,
}: {
  readonly goToStep: (stepIndex: number) => void;
  readonly progressStore: StepProgressStore;
  readonly sentenceOffset: number;
  readonly settledSentenceIndex: number | null;
  readonly stepIndex: number;
  readonly steps: readonly GuidedExplanationStep[];
  readonly transcriptModel: TranscriptModel;
}) {
  const transcriptRef = useRef<HTMLDivElement>(null);
  const stepProgress = useStepProgress(progressStore);
  const transcriptSentences = transcriptModel.sentences;

  const activePosition = activeNarrationPosition({
    progressPercent: stepProgress,
    sentences: transcriptModel.wordsByStep[stepIndex] ?? [],
    settledSentenceIndex,
  });

  const stepHasNarration =
    (transcriptModel.wordsByStep[stepIndex]?.length ?? 0) > 0;

  const activeSentenceIndex = stepHasNarration
    ? Math.min(
        sentenceOffset + (activePosition?.sentenceIndex ?? 0),
        Math.max(transcriptSentences.length - 1, 0)
      )
    : -1;

  const pastSentenceBoundary = stepHasNarration
    ? Math.max(activeSentenceIndex, 0)
    : Math.min(sentenceOffset, transcriptSentences.length);

  const activeWordIndex =
    (transcriptSentences[activeSentenceIndex]?.startWordIndex ?? 0) +
    (activePosition?.wordIndex ?? 0);

  const transcriptModules = useMemo(
    () => buildTranscriptModules(steps),
    [steps]
  );

  const activeModule =
    transcriptModules.find(
      (module) => stepIndex >= module.startStep && stepIndex < module.endStep
    ) ??
    transcriptModules[0] ??
    EMPTY_TRANSCRIPT_MODULE;

  const activeModuleIndex = transcriptModules.indexOf(activeModule);
  const previousModule = transcriptModules[activeModuleIndex - 1];
  const nextModule = transcriptModules[activeModuleIndex + 1];

  const lastModuleIndexRef = useRef(activeModuleIndex);

  useEffect(() => {
    const container = transcriptRef.current;

    if (container === null) {
      return;
    }

    const moduleChanged = lastModuleIndexRef.current !== activeModuleIndex;
    lastModuleIndexRef.current = activeModuleIndex;

    const sentenceElement =
      activeSentenceIndex < 0
        ? null
        : container.querySelector<HTMLElement>(
            `[data-transcript-sentence="${activeSentenceIndex}"]`
          );

    if (sentenceElement === null) {
      if (moduleChanged) {
        container.scrollTo({ top: 0 });
      }

      return;
    }

    const containerRect = container.getBoundingClientRect();
    const sentenceRect = sentenceElement.getBoundingClientRect();

    const targetTop =
      container.scrollTop +
      (sentenceRect.top - containerRect.top) -
      container.clientHeight / 2 +
      sentenceRect.height / 2;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    container.scrollTo({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      top: targetTop,
    });
  }, [activeModuleIndex, activeSentenceIndex]);

  return (
    <aside className="border-border/70 flex max-h-[45vh] w-full min-w-0 shrink-0 flex-col border-b lg:h-full lg:max-h-none lg:min-h-0 lg:w-[360px] lg:overflow-hidden lg:border-r lg:border-b-0">
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-3 px-6 pt-4">
          <p className="text-base leading-snug font-medium tracking-tight">
            Transcript
          </p>
          {transcriptModules.length > 1 ? (
            <p className="text-muted-foreground font-mono text-xs tabular-nums">
              {`${activeModuleIndex + 1}/${transcriptModules.length}`}
            </p>
          ) : null}
        </div>
        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-none px-6 pt-3 pb-6"
          ref={transcriptRef}
        >
          <p className="text-sm leading-6">
            {transcriptSentences.length === 0 ? (
              <span className="text-muted-foreground text-sm">
                No transcript is available for this explanation.
              </span>
            ) : (
              transcriptSentences.map((sentence, index) => {
                if (
                  sentence.stepIndex < activeModule.startStep ||
                  sentence.stepIndex >= activeModule.endStep
                ) {
                  return null;
                }

                const isActive = activeSentenceIndex === index;

                return (
                  <TranscriptSentenceButton
                    activeWordIndex={isActive ? activeWordIndex : null}
                    goToStep={goToStep}
                    isActive={isActive}
                    isPast={index < pastSentenceBoundary}
                    key={sentence.startWordIndex}
                    sentence={sentence}
                    sentenceRefIndex={index}
                  />
                );
              })
            )}
          </p>
        </div>
        {transcriptModules.length > 1 ? (
          <div className="border-border/70 border-t px-6 py-3">
            <div className="flex items-center justify-center gap-2">
              <button
                aria-label="Previous sub-lesson"
                className="bg-background text-muted-foreground hover:text-foreground hover:border-ring focus-visible:ring-ring disabled:hover:text-muted-foreground flex size-7 items-center justify-center rounded-full border transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-40"
                disabled={previousModule === undefined}
                onClick={() => {
                  if (previousModule !== undefined) {
                    goToStep(previousModule.startStep);
                  }
                }}
                type="button"
              >
                <ArrowLeftIcon aria-hidden="true" className="size-3.5" />
              </button>
              <button
                aria-label="Next sub-lesson"
                className="bg-background text-muted-foreground hover:text-foreground hover:border-ring focus-visible:ring-ring disabled:hover:text-muted-foreground flex size-7 items-center justify-center rounded-full border transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-40"
                disabled={nextModule === undefined}
                onClick={() => {
                  if (nextModule !== undefined) {
                    goToStep(nextModule.startStep);
                  }
                }}
                type="button"
              >
                <ChevronRightIcon aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
