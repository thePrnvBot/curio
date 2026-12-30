import type {
  GuidedExplanationLessonContent,
  GuidedExplanationStep,
} from "@curio/api/domain/course";
import { Button } from "@curio/ui/components/button";
import { ChapterRail } from "@curio/ui/components/micro/chapter-rail";
import { SignalOrb } from "@curio/ui/components/micro/signal-orb";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  SkipBackIcon,
  SkipForwardIcon,
} from "lucide-react";
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  m,
  useReducedMotion,
} from "motion/react";
import type { ReactElement } from "react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { logger } from "@/utils/logger";
import { playInteractionCue } from "@/utils/sound";
import {
  countCachedUtterances,
  getOrSynthesizeUtterance,
  readVoicePreferences,
  subscribeToVoiceCacheWrites,
  subscribeToVoicePreferences,
  subscribeToVoiceStatus,
} from "@/utils/voice/voice-manager";
import type {
  VoiceManagerStatus,
  VoicePreferences,
} from "@/utils/voice/voice-manager";
import {
  createNarrationChannel,
  narrationLog,
} from "@/utils/voice/voice-playback";
import type { NarrationChannel } from "@/utils/voice/voice-playback";
import { browserWakeLockSource, holdScreenAwake } from "@/utils/wake-lock";

import { guidedCodeLanguageHint } from "./guided-explanation-language";
import {
  playbackControlKind,
  playbackControlLabel,
  shouldPrefetchLessonVoice,
  showUpNextBlock,
} from "./guided-explanation-playback";
import {
  reducedStageVariants,
  stageVariants,
} from "./guided-explanation-stage-config";
import {
  guidedStepDurationMs,
  narrationSentences,
} from "./guided-explanation-timing";
import { speakStepLines } from "./guided-explanation-voice";
import {
  activeNarrationPosition,
  narrationWords,
} from "./guided-explanation-words";
import { GuidedMarkdownStage } from "./guided-markdown-stage";
import { LessonCompletionControls } from "./lesson-completion-controls";

interface TranscriptModule {
  readonly endStep: number;
  readonly startStep: number;
}

const EMPTY_TRANSCRIPT_MODULE: TranscriptModule = { endStep: 0, startStep: 0 };

const LazyGuidedCodeStage = lazy(async () => {
  const module = await import("./guided-explanation-stages");

  return { default: module.GuidedCodeStage };
});

const LazyGuidedFigureStage = lazy(async () => {
  const module = await import("./guided-figure-stage");

  return { default: module.GuidedFigureStage };
});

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

interface TranscriptSentence {
  readonly startWordIndex: number;
  readonly stepIndex: number;
  readonly text: string;
  readonly words: readonly string[];
}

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

function playbackStatusLabel(isPlaying: boolean, isLastStep: boolean) {
  if (isPlaying) {
    return "Playing";
  }

  if (isLastStep) {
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

// oxlint-disable-next-line complexity, react-doctor/no-giant-component -- the guided explanation player owns playback, narration, transcript and stage controls in one lifecycle.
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
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [stepProgress, setStepProgress] = useState(0);
  const prefersReducedMotion = useReducedMotion() ?? false;
  const previousStepIndexRef = useRef(stepIndex);
  // oxlint-disable-next-line react/refs
  const stepDirection = stepIndex >= previousStepIndexRef.current ? 1 : -1;
  useEffect(() => {
    previousStepIndexRef.current = stepIndex;
  }, [stepIndex]);

  const [voicePreferences, setVoicePreferences] =
    useState<VoicePreferences>(readVoicePreferences);

  const [voiceStatus, setVoiceStatus] = useState<VoiceManagerStatus>({
    kind: "idle",
  });

  useEffect(
    () =>
      subscribeToVoicePreferences(() => {
        setVoicePreferences(readVoicePreferences());
      }),
    []
  );
  useEffect(() => subscribeToVoiceStatus(setVoiceStatus), []);
  const lastVoiceErrorRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      voicePreferences.enabled &&
      voiceStatus.kind === "voice-failed" &&
      lastVoiceErrorRef.current !== voiceStatus.message
    ) {
      lastVoiceErrorRef.current = voiceStatus.message;
      toast.error(`Narration unavailable: ${voiceStatus.message}`);
    }

    if (voiceStatus.kind === "idle" || voiceStatus.kind === "synthesizing") {
      lastVoiceErrorRef.current = null;
    }
  }, [voiceStatus, voicePreferences.enabled]);

  const narrationChannelRef = useRef<NarrationChannel | null>(null);

  const [narratedSentenceIndex, setNarratedSentenceIndex] = useState<
    number | null
  >(null);

  const nextSentenceToSpeakRef = useRef<number | null>(null);
  const [voiceLineCounts, setVoiceLineCounts] = useState<number | null>(null);
  const cacheGeneration = useRef(0);
  const sentenceDurationsRef = useRef<Map<number, number>>(new Map());
  const narrationGenerationRef = useRef(0);

  const getNarrationChannel = useCallback(() => {
    const existing = narrationChannelRef.current;
    const channel = existing ?? createNarrationChannel();
    narrationChannelRef.current = channel;

    return channel;
  }, []);

  const stopActiveNarration = useCallback(
    (reason: string) => {
      narrationLog("stop narration:", reason);
      getNarrationChannel().stop();
    },
    [getNarrationChannel]
  );

  const isLastStep = stepIndex === steps.length - 1;

  const stepSentenceOffsets = useMemo(() => {
    const offsets: number[] = [];
    let offset = 0;

    for (const step of steps) {
      offsets.push(offset);
      offset += narrationSentences(step.narration).length;
    }

    return offsets;
  }, [steps]);

  const goToStep = useCallback(
    (nextStepIndex: number) => {
      const boundedIndex = Math.max(
        0,
        Math.min(nextStepIndex, steps.length - 1)
      );

      if (boundedIndex !== stepIndex) {
        playInteractionCue("select", {
          direction: boundedIndex > stepIndex ? "forward" : "back",
          emphasis: "subtle",
        });
      }

      narrationLog("go to step", boundedIndex);
      stopActiveNarration("step seek");
      const firstSentenceIndex = stepSentenceOffsets[boundedIndex] ?? 0;
      nextSentenceToSpeakRef.current = firstSentenceIndex;
      setNarratedSentenceIndex(firstSentenceIndex);
      setStepIndex(boundedIndex);
      setStepProgress(0);
    },
    [stepIndex, steps.length, stepSentenceOffsets, stopActiveNarration]
  );

  const replayFromStart = useCallback(() => {
    narrationLog("replay from step 0");
    goToStep(0);
    setIsPlaying(true);
  }, [goToStep]);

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

      const eventTarget = keyboardEvent.target;

      if (eventTarget instanceof HTMLElement) {
        const player = playerRef.current;

        if (
          eventTarget !== document.body &&
          player !== null &&
          !player.contains(eventTarget)
        ) {
          return;
        }

        if (
          eventTarget.isContentEditable ||
          eventTarget.closest(
            "input, textarea, select, button, a, summary, [role='button'], [role='link'], [contenteditable='true']"
          ) !== null
        ) {
          return;
        }
      }

      if (keyboardEvent.code === "Space") {
        keyboardEvent.preventDefault();

        if (!isPlaying && stepIndex === steps.length - 1) {
          narrationLog("spacebar -> replay");
          playInteractionCue("toggle");
          replayFromStart();

          return;
        }

        narrationLog("spacebar ->", isPlaying ? "pausing" : "playing");
        playInteractionCue("toggle");
        setIsPlaying((currentlyPlaying) => !currentlyPlaying);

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
  }, [goToStep, isPlaying, replayFromStart, stepIndex, steps.length]);

  const transcriptModel = useMemo(() => {
    const sentences: TranscriptSentence[] = [];
    const wordsByStep: (readonly (readonly string[])[])[] = [];
    let wordCount = 0;

    for (const [stepRefIndex, step] of steps.entries()) {
      const stepWords: (readonly string[])[] = [];

      for (const sentence of narrationSentences(step.narration)) {
        const words = narrationWords(sentence);
        stepWords.push(words);
        sentences.push({
          startWordIndex: wordCount,
          stepIndex: stepRefIndex,
          text: sentence,
          words,
        });
        wordCount += words.length;
      }

      wordsByStep.push(stepWords);
    }

    return { sentences, wordsByStep };
  }, [steps]);

  const transcriptSentences = transcriptModel.sentences;
  const transcriptSentenceCount = transcriptSentences.length;

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    if (voicePreferences.enabled) {
      cacheGeneration.current += 1;
      const generation = cacheGeneration.current;
      const totalLines = transcriptSentences.length;
      const sentences = transcriptSentences.map((sentence) => sentence.text);

      void (async () => {
        const cachedCount = await countCachedUtterances(
          sentences,
          voicePreferences
        );

        if (cancelled || cacheGeneration.current !== generation) {
          return;
        }

        narrationLog(`voice lines ready: ${cachedCount}/${totalLines}`);
        setVoiceLineCounts(cachedCount);
      })();

      unsubscribe = subscribeToVoiceCacheWrites(() => {
        cacheGeneration.current += 1;
        const latestGeneration = cacheGeneration.current;
        void (async () => {
          const cachedCount = await countCachedUtterances(
            sentences,
            voicePreferences
          );

          if (cancelled || cacheGeneration.current !== latestGeneration) {
            return;
          }

          setVoiceLineCounts(cachedCount);
        })();
      });
    } else {
      // oxlint-disable-next-line react/set-state-in-effect -- a disabled voice must reset the cached-line counter
      setVoiceLineCounts(null);
    }

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [transcriptSentences, voicePreferences]);

  useEffect(() => {
    let rafId = 0;
    let advanceTimer: number | undefined;
    const activeStep = steps[stepIndex];

    if (isPlaying && !voicePreferences.enabled && activeStep !== undefined) {
      // oxlint-disable-next-line react/set-state-in-effect -- each step restarts its progress bar from zero on the step change
      setStepProgress(0);
      const stepDurationMs = guidedStepDurationMs(activeStep);
      const startedAt = performance.now();

      const tick = () => {
        const percent = Math.min(
          ((performance.now() - startedAt) / stepDurationMs) * 100,
          100
        );

        setStepProgress(percent);

        if (percent < 100) {
          rafId = requestAnimationFrame(tick);
        }
      };

      rafId = requestAnimationFrame(tick);

      advanceTimer = window.setTimeout(() => {
        if (isLastStep) {
          setIsPlaying(false);

          return;
        }

        setStepIndex((currentStepIndex) => currentStepIndex + 1);
      }, stepDurationMs);
    }

    return () => {
      cancelAnimationFrame(rafId);

      if (advanceTimer !== undefined) {
        window.clearTimeout(advanceTimer);
      }
    };
  }, [isPlaying, stepIndex, isLastStep, steps, voicePreferences.enabled]);

  const stepSentenceOffset = stepSentenceOffsets[stepIndex] ?? 0;

  const activePosition = activeNarrationPosition({
    progressPercent: stepProgress,
    sentences: transcriptModel.wordsByStep[stepIndex] ?? [],
    settledSentenceIndex:
      voicePreferences.enabled && narratedSentenceIndex !== null
        ? narratedSentenceIndex - stepSentenceOffset
        : null,
  });

  const activeSentenceIndex = Math.min(
    stepSentenceOffset + (activePosition?.sentenceIndex ?? 0),
    Math.max(transcriptSentences.length - 1, 0)
  );

  const activeWordIndex =
    (transcriptSentences[activeSentenceIndex]?.startWordIndex ?? 0) +
    (activePosition?.wordIndex ?? 0);

  const showUpNext = showUpNextBlock({ isLastStep, isPlaying, stepProgress });
  const playbackControl = playbackControlKind({ isLastStep, isPlaying });

  useEffect(() => {
    let cancelled = false;
    const activeStep = steps[stepIndex];

    if (!isPlaying || !voicePreferences.enabled) {
      stopActiveNarration(isPlaying ? "voice disabled" : "paused");
    } else if (activeStep !== undefined) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting the reading position on a step change is the point
      setStepProgress(0);
      narrationGenerationRef.current += 1;
      const generation = narrationGenerationRef.current;

      const isCancelled = () =>
        generation !== narrationGenerationRef.current;

      const stepSentences = narrationSentences(
        steps[stepIndex]?.narration ?? ""
      );

      const firstSentenceIndex = stepSentenceOffsets[stepIndex] ?? 0;
      const nextGlobalSentenceIndex = nextSentenceToSpeakRef.current;

      const startSentenceIndex =
        nextGlobalSentenceIndex !== null &&
        nextGlobalSentenceIndex >= firstSentenceIndex &&
        nextGlobalSentenceIndex <= firstSentenceIndex + stepSentences.length
          ? nextGlobalSentenceIndex - firstSentenceIndex
          : 0;

      void (async () => {
        let playbackErrorReported = false;

        try {
          await speakStepLines({
            firstSentenceIndex,
            isCancelled,
            onPlaybackError: (error) => {
              if (!playbackErrorReported) {
                playbackErrorReported = true;
                logger.warn("Guided narration playback failed", error);

                if (!cancelled && !isCancelled()) {
                  toast.error(
                    "Narration audio couldn't play. You can keep reading or try again."
                  );
                }
              }
            },
            onSentenceFinished: (nextIndex) => {
              nextSentenceToSpeakRef.current = nextIndex;
            },
            onProgress: (percent) => {
              if (!cancelled && !isCancelled()) {
                setStepProgress(percent);
              }
            },
            onSentenceLit: (globalSentenceIndex) => {
              setNarratedSentenceIndex(globalSentenceIndex);
            },
            onUtteranceReady: (globalSentenceIndex, durationMs) => {
              sentenceDurationsRef.current.set(globalSentenceIndex, durationMs);
            },
            play: async (utterance) => {
              await getNarrationChannel().play(
                utterance.cacheKey,
                utterance.wav
              );
            },
            sentences: stepSentences,
            startSentenceIndex,
            nextStepSentence:
              stepIndex < steps.length - 1
                ? narrationSentences(steps[stepIndex + 1]?.narration ?? "")[0]
                : undefined,
            speakFallbackMs:
              guidedStepDurationMs(activeStep) /
              Math.max(stepSentences.length, 1),
            synthesize: async (text) =>
              await getOrSynthesizeUtterance(
                text,
                voicePreferences,
                "foreground"
              ),
          });
        } catch (error: unknown) {
          if (!cancelled && !isCancelled()) {
            logger.error("Guided narration failed", error);
            toast.error(
              "Narration stopped unexpectedly. You can retry or continue reading."
            );
            setIsPlaying(false);
          }
        }

        if (cancelled || isCancelled()) {
          return;
        }

        setStepProgress(100);

        if (stepIndex < steps.length - 1) {
          narrationLog("step complete -> next step");
          playInteractionCue("navigate", { emphasis: "subtle" });
          setStepIndex((currentStepIndex) => currentStepIndex + 1);
        } else {
          narrationLog("lesson narration finished");
          setIsPlaying(false);
        }
      })();
    }

    return () => {
      cancelled = true;
      narrationGenerationRef.current += 1;
      stopActiveNarration("narration loop restarted");
    };
  }, [
    isPlaying,
    voicePreferences,
    stepIndex,
    stepSentenceOffsets,
    steps,
    stopActiveNarration,
    getNarrationChannel,
  ]);

  const transcriptRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    transcriptRef.current
      ?.querySelector(`[data-transcript-sentence="${activeSentenceIndex}"]`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [activeSentenceIndex]);

  const currentStep =
    steps[stepIndex] ??
    steps.at(-1) ??
    ({
      narration: "",
      visual: { kind: "markdown", source: "" },
    } satisfies GuidedExplanationStep);

  let currentStageKey = `step:${stepIndex}`;

  if (currentStep.visual.kind === "code") {
    currentStageKey = `code:${currentStep.visual.language ?? ""}`;
  } else if (currentStep.visual.kind === "figure") {
    currentStageKey = "figure";
  }

  const transcriptModules = useMemo(() => {
    const modules: TranscriptModule[] = [];
    let moduleStartStep = 0;
    let moduleCharacters = 0;

    for (const [stepIdx, step] of steps.entries()) {
      moduleCharacters += step.narration.length;

      if (moduleCharacters >= 900 && stepIdx + 1 < steps.length) {
        modules.push({ endStep: stepIdx + 1, startStep: moduleStartStep });
        moduleStartStep = stepIdx + 1;
        moduleCharacters = 0;
      }
    }

    modules.push({ endStep: steps.length, startStep: moduleStartStep });

    return modules;
  }, [steps]);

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
    let cancelled = false;

    if (
      shouldPrefetchLessonVoice({
        isEnabled: voicePreferences.enabled,
        isPlaying,
      })
    ) {
      const firstBackgroundStep = stepIndex + 2;
      const sentenceQueue: string[] = [];

      for (const sentence of transcriptSentences) {
        if (sentence.stepIndex >= firstBackgroundStep) {
          sentenceQueue.push(sentence.text);
        }
      }

      void Promise.all(
        sentenceQueue.map(async (sentenceText) => {
          if (cancelled) {
            return;
          }

          await getOrSynthesizeUtterance(
            sentenceText,
            voicePreferences,
            "background"
          );
        })
      );
    }

    return () => {
      cancelled = true;
    };
  }, [isPlaying, stepIndex, transcriptSentences, voicePreferences]);
  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: 0 });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- activeModuleIndex exists to lash the scroll reset to module changes
  }, [activeModuleIndex]);

  const transcript = (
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
            {transcriptSentences.map((sentence, sentenceRefIndex) => {
              if (
                sentence.stepIndex < activeModule.startStep ||
                sentence.stepIndex >= activeModule.endStep
              ) {
                return null;
              }

              const isPast = sentenceRefIndex < activeSentenceIndex;
              const isActive = sentenceRefIndex === activeSentenceIndex;

              const { active, after, before } = splitAroundActiveWord(
                sentence,
                isActive ? activeWordIndex : null
              );

              return (
                <span key={sentenceRefIndex}>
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
                      <span className={ACTIVE_TRANSCRIPT_WORD_CLASS}>
                        {active}
                      </span>
                    )}
                    {after === "" ? null : ` ${after}`}
                  </button>{" "}
                </span>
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

  const stageContentClass =
    currentStep.visual.kind === "code" || currentStep.visual.kind === "figure"
      ? "flex w-full flex-1 flex-col"
      : "mx-auto flex w-full max-w-5xl flex-1 flex-col";

  let stageHeaderLabel = "Notes";

  if (currentStep.visual.kind === "code") {
    stageHeaderLabel = currentStep.visual.language ?? "Code";
  } else if (currentStep.visual.kind === "figure") {
    stageHeaderLabel = props.content.figure?.title ?? "Figure";
  }

  let stageBody: ReactElement;

  if (currentStep.visual.kind === "code") {
    stageBody = (
      <Suspense fallback={<GuidedStageLoadingFallback />}>
        <LazyGuidedCodeStage
          focus={currentStep.visual.focus}
          language={guidedCodeLanguageHint(
            currentStep.visual.language,
            currentStep.visual.source ?? ""
          )}
          narration={currentStep.narration}
          source={currentStep.visual.source ?? ""}
        />
      </Suspense>
    );
  } else if (currentStep.visual.kind === "figure") {
    stageBody =
      props.content.figure === undefined ? (
        <p className="text-muted-foreground py-6 text-sm">
          This figure is unavailable.
        </p>
      ) : (
        <Suspense fallback={<GuidedStageLoadingFallback />}>
          <LazyGuidedFigureStage
            html={props.content.figure.html}
            pose={currentStep.visual.pose}
            title={props.content.figure.title}
          />
        </Suspense>
      );
  } else {
    stageBody = (
      <GuidedMarkdownStage source={currentStep.visual.source ?? ""} />
    );
  }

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

  let signalState: "idle" | "listening" | "speaking" | "thinking" =
    "speaking";

  if (!isPlaying) {
    signalState = "idle";
  } else if (
    voiceStatus.kind === "loading-model" ||
    voiceStatus.kind === "synthesizing"
  ) {
    signalState = "thinking";
  }

  const stageAndControls = (
    <div className="flex min-h-0 flex-1 flex-col lg:overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-none scroll-smooth p-6">
        <div className={stageContentClass}>
          <AnimatePresence custom={stepDirection} initial={false} mode="wait">
            <m.div
              animate="center"
              className="flex flex-1 flex-col"
              custom={stepDirection}
              exit="exit"
              initial="enter"
              key={currentStageKey}
              variants={
                prefersReducedMotion ? reducedStageVariants : stageVariants
              }
            >
              <div className="flex items-center justify-between py-2.5">
                <p className="text-muted-foreground text-xs font-medium">
                  {stageHeaderLabel}
                </p>
                <p className="text-muted-foreground text-xs tabular-nums">
                  {`${stepIndex + 1}/${steps.length}`}
                </p>
              </div>
              <div className="flex flex-1 flex-col">{stageBody}</div>
            </m.div>
          </AnimatePresence>
        </div>
      </div>

      <div className="border-border/70 border-t px-6 pt-4 pb-2">
        <div className="mx-auto w-full max-w-5xl">
          <ChapterRail
            activeIndex={stepIndex}
            onSelect={goToStep}
            progressPercent={stepProgress}
            steps={chapterSteps}
          />
        </div>
        <div className="mx-auto mt-3 flex w-full max-w-5xl items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {playbackControl === "finished" ? (
              <Button
                aria-label="Replay explanation"
                onClick={replayFromStart}
                size="sm"
              >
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
                onClick={() => {
                  narrationLog(
                    "play button clicked ->",
                    isPlaying ? "pausing" : "playing"
                  );
                  playInteractionCue("toggle");
                  setIsPlaying((currentlyPlaying) => !currentlyPlaying);
                }}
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
            <span className="text-muted-foreground flex items-center gap-1.5 text-xs tabular-nums">
              <SignalOrb state={signalState} />
              {playbackStatusLabel(isPlaying, isLastStep)} · {stepIndex + 1}/
              {steps.length}
              {voicePreferences.enabled ? (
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
                completed={props.completed}
                courseId={props.courseId}
                lessonId={props.lessonId}
                nextLessonId={props.nextLessonId}
                nextLessonTitle={props.nextLessonTitle}
                onGoToLesson={props.onGoToLesson}
              />
            </div>
          </m.div>
        ) : null}
      </AnimatePresence>
    </div>
  );

  return (
    <LazyMotion features={domAnimation}>
      <div
        className="grid h-full min-h-0 flex-1 lg:grid-cols-[minmax(300px,380px)_1fr] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden"
        ref={playerRef}
      >
        {transcript}
        {stageAndControls}
      </div>
    </LazyMotion>
  );
}
