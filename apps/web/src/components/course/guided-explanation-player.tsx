import type {
  GuidedExplanationLessonContent,
  GuidedExplanationStep,
} from "@curio/api/domain/course";
import { Button } from "@curio/ui/components/button";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  SkipBackIcon,
  SkipForwardIcon,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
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

/** A contiguous group of steps kept short enough that the transcript never
 * grows tall enough to need heavy wheel scrolling. */
interface TranscriptModule {
  readonly endStep: number;
  readonly startStep: number;
}

/** Stable fallback for lessons whose step list is empty, so module lookups
 * stay total without inventing a module on every render. */
const EMPTY_TRANSCRIPT_MODULE: TranscriptModule = { endStep: 0, startStep: 0 };

const LazyGuidedCodeStage = lazy(() =>
  import("./guided-explanation-stages").then((module) => ({
    default: module.GuidedCodeStage,
  }))
);
const LazyGuidedFigureStage = lazy(() =>
  import("./guided-figure-stage").then((module) => ({
    default: module.GuidedFigureStage,
  }))
);

function GuidedStageLoadingFallback(): ReactElement {
  return (
    <div
      aria-busy="true"
      className="bg-muted/25 min-h-56 flex-1 animate-pulse rounded-xl"
    >
      <output className="sr-only">Loading visual…</output>
    </div>
  );
}

/** One spoken sentence of the transcript, with its words addressable so the
 * reading position can land on the word being narrated. */
interface TranscriptSentence {
  /** Global index of the sentence's first word in transcript reading order. */
  readonly startWordIndex: number;
  readonly stepIndex: number;
  readonly text: string;
  readonly words: readonly string[];
}

/** Transcript sentence coloring past/current/upcoming reading position. */
function transcriptSentenceClass(isPast: boolean, isActive: boolean): string {
  if (isActive) {
    return "text-foreground cursor-pointer [box-decoration-break:clone] transition-colors duration-200";
  }
  return isPast
    ? "text-foreground/70 cursor-pointer [box-decoration-break:clone] transition-colors duration-200 hover:text-foreground/90"
    : "text-foreground/45 cursor-pointer [box-decoration-break:clone] transition-colors duration-200 hover:text-foreground/70";
}

/** The single word the voice is on right now. */
const ACTIVE_TRANSCRIPT_WORD_CLASS =
  "bg-brand/10 text-foreground -mx-0.5 rounded-sm px-0.5 font-medium [box-decoration-break:clone] transition-colors duration-200";

/** Splits a sentence into the text before the spoken word, the word itself and
 * the text after it, so only one span needs styling per render and the spaces
 * between words are preserved. */
function splitAroundActiveWord(
  sentence: TranscriptSentence,
  activeWordIndex: number | null
): {
  readonly active: string | null;
  readonly after: string;
  readonly before: string;
} {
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

/** Short playback label shown beside the seek buttons. */
function playbackStatusLabel(isPlaying: boolean, isLastStep: boolean): string {
  if (isPlaying) {
    return "Playing";
  }
  if (isLastStep) {
    return "Complete";
  }
  return "Paused";
}

/** Model/synthesis progress appended to the playback label while voice runs. */
function narrationStatusSuffix(voiceStatus: VoiceManagerStatus): string {
  if (voiceStatus.kind === "loading-model") {
    return ` · narration model ${voiceStatus.percent}%`;
  }
  if (voiceStatus.kind === "synthesizing") {
    return " · narrating…";
  }
  return "";
}

// The narration state machine spans several effects; splitting it further
// scattered related state without making any piece simpler.
// oxlint-disable-next-line complexity
export function GuidedExplanationPlayer(props: {
  content: GuidedExplanationLessonContent;
  completed: boolean;
  courseId: string;
  lessonId: string;
  nextLessonId: string | null;
  nextLessonTitle: string | null;
  onGoToLesson: (lessonId: string | null) => void;
}): ReactElement {
  const { steps } = props.content;
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [stepProgress, setStepProgress] = useState(0);
  const prefersReducedMotion = useReducedMotion();
  // Direction of the last step change: the stage slides with the narration.
  // The comparison must happen during render — the transition variants need
  // the direction in the same commit the step changes, before any effect runs.
  const previousStepIndexRef = useRef(stepIndex);
  // oxlint-disable-next-line react/refs
  const stepDirection = stepIndex >= previousStepIndexRef.current ? 1 : -1;
  useEffect(() => {
    previousStepIndexRef.current = stepIndex;
  }, [stepIndex]);

  // Narration: preferences arrive from the manager (localStorage-backed),
  // and sentence audio is synthesized per active sentence and cached.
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
  // Voice failures were previously silent (console-only): surface them so a
  // model-download/runtime error is visible instead of "no audio, no signs".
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

  // One sentence's narration channel + which sentence the voice is on.
  const narrationChannelRef = useRef<NarrationChannel | null>(null);
  const [narratedSentenceIndex, setNarratedSentenceIndex] = useState<
    number | null
  >(null);
  const nextSentenceToSpeakRef = useRef<number | null>(null);
  // How many of this lesson's sentences have stored audio — shown as
  // "N/M lines" next to Playing/Paused. Re-probed as steps advance and when
  // background sweeps finish writing lines (cache subscription).
  const [voiceLineCounts, setVoiceLineCounts] = useState<number | null>(null);
  const cacheGeneration = useRef(0);
  // Global sentence index -> synthesized audio duration (diagnostics + the
  // prefetch's skip guard).
  const sentenceDurationsRef = useRef<Map<number, number>>(new Map());
  // Generation counter for the narration loop: bumped on every cancel so a
  // superseded loop's async steps abort instead of speaking over the new one.
  const narrationGenerationRef = useRef(0);

  const getNarrationChannel = useCallback((): NarrationChannel => {
    if (narrationChannelRef.current === null) {
      narrationChannelRef.current = createNarrationChannel();
    }
    return narrationChannelRef.current;
  }, []);

  const stopActiveNarration = useCallback(
    (reason: string): void => {
      narrationLog("stop narration:", reason);
      getNarrationChannel().stop();
    },
    [getNarrationChannel]
  );

  // Restart the explanation when a different guided lesson is opened.
  useEffect(() => {
    narrationLog("lesson changed -> restart at step 0");
    // oxlint-disable-next-line react/set-state-in-effect -- resetting the playback state machine on lesson change is the point of this effect
    setStepIndex(0);
    setStepProgress(0);
    setIsPlaying(true);
    setNarratedSentenceIndex(null);
    nextSentenceToSpeakRef.current = 0;
    stopActiveNarration("lesson restarted");
    sentenceDurationsRef.current = new Map();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- lessonId exists to trigger the restart; it is never read inside
  }, [props.lessonId, stopActiveNarration]);

  const isLastStep = stepIndex === steps.length - 1;

  // Global index of each step's first sentence (the narration loop and the
  // seek handler translate step indexes into transcript line indexes).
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
    (nextStepIndex: number): void => {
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

  // Finished state: the main control restarts the explanation from the top
  // instead of sitting disabled at the last step.
  const replayFromStart = useCallback((): void => {
    narrationLog("replay from step 0");
    goToStep(0);
    setIsPlaying(true);
  }, [goToStep]);

  // A narrated lesson easily outlasts the OS idle timer: hold the screen awake
  // while playback runs. The keeper re-acquires the lock when the tab returns
  // and releases it on pause, completion and unmount.
  useEffect(() => {
    if (!isPlaying) {
      return;
    }
    return holdScreenAwake(browserWakeLockSource());
  }, [isPlaying]);

  // Keyboard: space toggles playback, arrows step (institute-style). The
  // listener is scoped to the player/body and never steals keys from inputs,
  // buttons, links or contenteditable regions.
  const playerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handleKeyDown(keyboardEvent: KeyboardEvent): void {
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

  // Transcript: the narration reads as one continuous paragraph; the word
  // currently being narrated lights up. Sentences are flattened step by step
  // so the reading position tracks playback across step boundaries, and every
  // sentence keeps its words so the highlight can travel word by word.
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

  // "N/M lines ready": count this lesson's sentences with cached audio and
  // refresh on cache writes (playback misses, background sweeps) so the
  // status stays truthful while narration lines generate.
  useEffect(() => {
    if (!voicePreferences.enabled) {
      // oxlint-disable-next-line react/set-state-in-effect -- a disabled voice must reset the cached-line counter
      setVoiceLineCounts(null);
      return;
    }
    cacheGeneration.current += 1;
    const generation = cacheGeneration.current;
    const totalLines = transcriptSentences.length;
    void (async () => {
      const cachedCount = await countCachedUtterances(
        transcriptSentences.map((sentence) => sentence.text),
        voicePreferences
      );
      if (cacheGeneration.current === generation) {
        narrationLog(`voice lines ready: ${cachedCount}/${totalLines}`);
        setVoiceLineCounts(cachedCount);
      }
    })();
    return subscribeToVoiceCacheWrites(() => {
      cacheGeneration.current += 1;
      const latestGeneration = cacheGeneration.current;
      void (async () => {
        const cachedCount = await countCachedUtterances(
          transcriptSentences.map((sentence) => sentence.text),
          voicePreferences
        );
        if (cacheGeneration.current === latestGeneration) {
          setVoiceLineCounts(cachedCount);
        }
      })();
    });
  }, [transcriptSentences, voicePreferences]);

  // rAF-driven step clock: drives the per-step progress bar and advances to
  // the next step when the current step's duration elapses. Only used when
  // narration is OFF — with the voice on, the audio-driven loop below owns
  // pacing (the estimate clock would cut sentences off mid-word).
  useEffect(() => {
    if (!isPlaying || voicePreferences.enabled) {
      return;
    }
    const activeStep = steps[stepIndex];
    if (activeStep === undefined) {
      return;
    }
    // oxlint-disable-next-line react/set-state-in-effect -- each step restarts its progress bar from zero on the step change
    setStepProgress(0);
    const stepDurationMs = guidedStepDurationMs(activeStep);
    const startedAt = performance.now();
    let rafId = 0;
    const tick = (): void => {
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
    const advanceTimer = window.setTimeout(() => {
      if (isLastStep) {
        setIsPlaying(false);
        return;
      }
      setStepIndex((currentStepIndex) => currentStepIndex + 1);
    }, stepDurationMs);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(advanceTimer);
    };
  }, [isPlaying, stepIndex, isLastStep, steps, voicePreferences.enabled]);

  // The voice loop lights the sentence it has started speaking; the word
  // inside that sentence comes from how far its audio has played, so the
  // reading position travels through the words instead of jumping sentence to
  // sentence. Without voice, the estimate clock drives the same fraction.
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

  // The Up next/completion block only appears after the final voice line has
  // finished, so it never steals vertical space while the explanation plays.
  const showUpNext = showUpNextBlock({ isLastStep, isPlaying, stepProgress });
  // The main control becomes a Replay affordance once playback has finished,
  // instead of disabling itself at the last step.
  const playbackControl = playbackControlKind({ isLastStep, isPlaying });

  // Audio-driven narration loop: with the voice on, each step's lines are
  // synthesized (cache-first) and spoken IN FULL, one at a time — the step
  // advances when its last line ends. This replaces the estimate clock, which
  // cut sentences off mid-word whenever the text-length estimate ran faster
  // than real audio. Pausing/seeking/lesson changes cancel the loop; resuming
  // restarts the current step from its first line.
  useEffect(() => {
    if (!isPlaying || !voicePreferences.enabled) {
      stopActiveNarration(isPlaying ? "voice disabled" : "paused");
      return;
    }
    const activeStep = steps[stepIndex];
    if (activeStep === undefined) {
      return;
    }
    // A new step starts at zero: keeping the previous step's 100% for a frame
    // would light the new step's last word before its narration begins.
    // oxlint-disable-next-line react/set-state-in-effect -- resetting the reading position on a step change is the point
    setStepProgress(0);
    narrationGenerationRef.current += 1;
    const generation = narrationGenerationRef.current;
    const isCancelled = (): boolean =>
      generation !== narrationGenerationRef.current;
    const stepSentences = narrationSentences(steps[stepIndex]?.narration ?? "");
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
              if (!isCancelled()) {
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
            if (!isCancelled()) {
              setStepProgress(percent);
            }
          },
          onSentenceLit: (globalSentenceIndex) => {
            setNarratedSentenceIndex(globalSentenceIndex);
          },
          onUtteranceReady: (globalSentenceIndex, durationMs) => {
            sentenceDurationsRef.current.set(globalSentenceIndex, durationMs);
          },
          play: (utterance) =>
            getNarrationChannel().play(utterance.cacheKey, utterance.wav),
          sentences: stepSentences,
          startSentenceIndex,
          nextStepSentence:
            stepIndex < steps.length - 1
              ? narrationSentences(steps[stepIndex + 1]?.narration ?? "")[0]
              : undefined,
          speakFallbackMs:
            guidedStepDurationMs(activeStep) /
            Math.max(stepSentences.length, 1),
          synthesize: (text) =>
            getOrSynthesizeUtterance(text, voicePreferences, "foreground"),
        });
      } catch (error: unknown) {
        if (!isCancelled()) {
          logger.error("Guided narration failed", error);
          toast.error(
            "Narration stopped unexpectedly. You can retry or continue reading."
          );
          setIsPlaying(false);
        }
      }
      if (isCancelled()) {
        return;
      }
      setStepProgress(100);
      if (stepIndex < steps.length - 1) {
        narrationLog("step complete -> next step");
        // Institute-style animation sound: a soft blip marks the transition.
        playInteractionCue("navigate", { emphasis: "subtle" });
        setStepIndex(stepIndex + 1);
      } else {
        narrationLog("lesson narration finished");
        setIsPlaying(false);
      }
    })();
    return () => {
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

  // Keep the lit sentence in view.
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

  // Consecutive code steps keep the same stage mounted, so the stage can morph
  // its lines (survivors spring to new slots, new lines blur in, removed lines
  // fade out) instead of the whole excerpt remounting. Figure steps share one
  // mounted frame too and only post their pose into it. Only a language change
  // or a move between visual kinds re-keys the stage and plays the wrapper
  // transition.
  let currentStageKey = `step:${stepIndex}`;
  if (currentStep.visual.kind === "code") {
    currentStageKey = `code:${currentStep.visual.language ?? ""}`;
  } else if (currentStep.visual.kind === "figure") {
    currentStageKey = "figure";
  }

  // Long narrations are broken into sub-lesson modules - contiguous step
  // groups kept short enough that the transcript never grows tall enough to
  // need heavy wheel scrolling. Playback crosses module boundaries on its
  // own as steps advance.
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

  // Fill the distant lesson tail only while paused. During playback, the
  // audio loop synthesizes the current line and one line ahead (including
  // across a step boundary); bulk work used to queue ahead of lines the
  // learner was waiting to hear.
  useEffect(() => {
    if (
      !shouldPrefetchLessonVoice({
        isEnabled: voicePreferences.enabled,
        isPlaying,
      })
    ) {
      return;
    }
    let cancelled = false;
    // The active step is spoken live and the next step's first sentence is
    // looked ahead by `speakStepLines`; do not enqueue either as background.
    const firstBackgroundStep = stepIndex + 2;
    const sentenceQueue = transcriptSentences
      .filter((sentence) => sentence.stepIndex >= firstBackgroundStep)
      .map((sentence) => sentence.text);
    void (async () => {
      for (const sentenceText of sentenceQueue) {
        if (cancelled) {
          return;
        }
        // Sequential on purpose: synthesis is the same queued engine the
        // narration loop rides, so order matters and parallel calls would
        // thrash the cache queue.
        // oxlint-disable-next-line no-await-in-loop
        await getOrSynthesizeUtterance(
          sentenceText,
          voicePreferences,
          "background"
        );
      }
    })();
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
            <p className="text-muted-foreground font-mono text-[11px] tabular-nums">
              {`${activeModuleIndex + 1}/${transcriptModules.length}`}
            </p>
          ) : null}
        </div>
        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-none px-6 pt-3 pb-6"
          ref={transcriptRef}
        >
          {/* Only the active sub-lesson module is on the page; the rest are
           * reached through the continuar buttons below. */}
          <p className="text-[15px] leading-7">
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
                    // Prose segments stay out of tab order on purpose:
                    // arrow keys already seek steps.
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
          // Fixed footer below the scroll area: the pager never drifts
          // with content length.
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

  // Code walkthroughs and figures use the full pane width: long excerpts keep
  // their natural line length and figures get room to breathe instead of being
  // squeezed into the prose column.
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

  const stageAndControls = (
    <div className="flex min-h-0 flex-1 flex-col lg:overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-none scroll-smooth p-6">
        <div className={stageContentClass}>
          <AnimatePresence custom={stepDirection} initial={false} mode="wait">
            <motion.div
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
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <div className="border-border/70 border-t px-6 pt-4 pb-2">
        <div className="bg-muted mx-auto mb-3 h-1 w-full max-w-5xl overflow-hidden rounded-full">
          <div
            className="bg-brand h-full rounded-full transition-[width] duration-150 ease-linear"
            style={{ width: `${Math.min(stepProgress, 100)}%` }}
          />
        </div>
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {playbackControl === "finished" ? (
              <Button
                aria-label="Replay explanation"
                className="gap-1.5 pr-3 pl-2.5"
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
              {isPlaying && voicePreferences.enabled ? (
                <span aria-hidden="true" className="relative flex size-2">
                  <span className="bg-brand absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" />
                  <span className="bg-brand relative inline-flex size-2 rounded-full" />
                </span>
              ) : null}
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
          <motion.div
            animate={{ height: "auto" }}
            className="overflow-hidden"
            exit={{ height: 0 }}
            initial={{ height: 0 }}
            transition={
              prefersReducedMotion
                ? { duration: 0.01 }
                : { duration: 0.7, ease: "easeOut" }
            }
          >
            <motion.div
              animate={{ opacity: 1, y: 0 }}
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
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );

  return (
    <div
      className="grid h-full min-h-0 flex-1 lg:grid-cols-[minmax(300px,380px)_1fr] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden"
      ref={playerRef}
    >
      {transcript}
      {stageAndControls}
    </div>
  );
}
