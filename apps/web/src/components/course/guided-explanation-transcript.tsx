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
    return "text-foreground cursor-pointer [box-decoration-break:clone] transition-colors duration-200";
  }

  return isPast
    ? "text-foreground/70 cursor-pointer [box-decoration-break:clone] transition-colors duration-200 hover:text-foreground/90"
    : "text-foreground/45 cursor-pointer [box-decoration-break:clone] transition-colors duration-200 hover:text-foreground/70";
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

  const activeSentenceIndex = Math.min(
    sentenceOffset + (activePosition?.sentenceIndex ?? 0),
    Math.max(transcriptSentences.length - 1, 0)
  );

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

  useEffect(() => {
    transcriptRef.current
      ?.querySelector(`[data-transcript-sentence="${activeSentenceIndex}"]`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [activeSentenceIndex]);

  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: 0 });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- activeModuleIndex exists to lash the scroll reset to module changes
  }, [activeModuleIndex]);

  return (
    <aside className="border-border/70 w-full shrink-0 border-b lg:h-full lg:min-h-0 lg:w-[360px] lg:overflow-hidden lg:border-r lg:border-b-0">
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3 px-6 pt-4">
          <p className="section-label">Transcript</p>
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
          <p className="text-base leading-7">
            {transcriptSentences.map((sentence, index) => {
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
                  isPast={index < activeSentenceIndex}
                  key={sentence.startWordIndex}
                  sentence={sentence}
                  sentenceRefIndex={index}
                />
              );
            })}
          </p>
        </div>
        {transcriptModules.length > 1 ? (
          <div className="border-border/70 border-t px-6 py-3">
            <div className="flex items-center justify-center gap-2">
              <button
                aria-label="Previous sub-lesson"
                className="bg-background text-muted-foreground hover:text-foreground hover:border-ring disabled:hover:text-muted-foreground flex size-7 items-center justify-center rounded-full border transition-colors disabled:opacity-40"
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
                className="bg-background text-muted-foreground hover:text-foreground hover:border-ring disabled:hover:text-muted-foreground flex size-7 items-center justify-center rounded-full border transition-colors disabled:opacity-40"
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
