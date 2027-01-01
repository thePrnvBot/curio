import type { GuidedExplanationLessonContent } from "@curio/api/domain/course";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

import { shouldPrefetchLessonVoice } from "./guided-explanation-playback";
import { createStepProgressStore } from "./guided-explanation-progress";
import type { StepProgressStore } from "./guided-explanation-progress";
import {
  guidedStepDurationMs,
  narrationSentences,
} from "./guided-explanation-timing";
import { buildTranscriptModel } from "./guided-explanation-transcript-model";
import type { TranscriptModel } from "./guided-explanation-transcript-model";
import { speakStepLines } from "./guided-explanation-voice";

export interface GuidedExplanationPlayback {
  readonly goToStep: (nextStepIndex: number) => void;
  readonly isLastStep: boolean;
  readonly isPlaying: boolean;
  readonly progressStore: StepProgressStore;
  readonly replayFromStart: () => void;
  readonly sentenceOffset: number;
  readonly settledSentenceIndex: number | null;
  readonly stepIndex: number;
  readonly transcriptModel: TranscriptModel;
  readonly togglePlayback: (source: "button" | "spacebar") => void;
  readonly voiceLineCounts: number | null;
  readonly voicePreferences: VoicePreferences;
  readonly voiceStatus: VoiceManagerStatus;
}

export function useGuidedExplanationPlayback(
  steps: GuidedExplanationLessonContent["steps"]
) {
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(steps.length > 0);
  const [stepRestartToken, setStepRestartToken] = useState(0);
  // oxlint-disable-next-line react/use-memo -- the store is a stable per-player singleton
  const progressStore = useMemo(() => createStepProgressStore(), []);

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

  const isLastStep = steps.length > 0 && stepIndex === steps.length - 1;

  const stepSentenceOffsets = useMemo(() => {
    const offsets: number[] = [];
    let offset = 0;

    for (const step of steps) {
      offsets.push(offset);
      offset += narrationSentences(step.narration).length;
    }

    return offsets;
  }, [steps]);

  const transcriptModel = useMemo(() => buildTranscriptModel(steps), [steps]);

  const transcriptSentences = transcriptModel.sentences;

  const goToStep = useCallback(
    (nextStepIndex: number) => {
      if (steps.length === 0) {
        return;
      }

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
      setStepRestartToken((token) => token + 1);
      progressStore.set(0);
    },
    [
      progressStore,
      stepIndex,
      steps.length,
      stepSentenceOffsets,
      stopActiveNarration,
    ]
  );

  const replayFromStart = useCallback(() => {
    if (steps.length === 0) {
      return;
    }

    narrationLog("replay from step 0");
    goToStep(0);
    setIsPlaying(true);
  }, [goToStep, steps.length]);

  const togglePlayback = useCallback(
    (source: "button" | "spacebar") => {
      narrationLog(
        source === "button" ? "play button clicked ->" : "spacebar ->",
        isPlaying ? "pausing" : "playing"
      );
      playInteractionCue("toggle");
      setIsPlaying((currentlyPlaying) => !currentlyPlaying);
    },
    [isPlaying]
  );

  const sentenceOffset = stepSentenceOffsets[stepIndex] ?? 0;

  const settledSentenceIndex =
    voicePreferences.enabled && narratedSentenceIndex !== null
      ? narratedSentenceIndex - sentenceOffset
      : null;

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

  const timerStepRef = useRef<{
    readonly stepIndex: number;
    readonly token: number;
  } | null>(null);

  useEffect(() => {
    let rafId = 0;
    let advanceTimer: number | undefined;
    const activeStep = steps[stepIndex];

    if (isPlaying && !voicePreferences.enabled && activeStep !== undefined) {
      const stepDurationMs = guidedStepDurationMs(activeStep);
      const timerStep = timerStepRef.current;

      const resumingStep =
        timerStep !== null &&
        timerStep.stepIndex === stepIndex &&
        timerStep.token === stepRestartToken;

      const startPercent = resumingStep
        ? Math.min(Math.max(progressStore.getSnapshot(), 0), 100)
        : 0;

      timerStepRef.current = { stepIndex, token: stepRestartToken };

      if (!resumingStep) {
        progressStore.set(0);
      }

      const elapsedMs = (stepDurationMs * startPercent) / 100;
      const startedAt = performance.now() - elapsedMs;

      const tick = (now: number) => {
        const percent = Math.min(
          ((now - startedAt) / stepDurationMs) * 100,
          100
        );

        progressStore.set(percent);

        if (percent < 100) {
          rafId = requestAnimationFrame(tick);
        }
      };

      rafId = requestAnimationFrame(tick);

      advanceTimer = window.setTimeout(
        () => {
          if (isLastStep) {
            progressStore.set(100);
            setIsPlaying(false);

            return;
          }

          progressStore.set(0);
          setStepIndex((currentStepIndex) => currentStepIndex + 1);
        },
        Math.max(stepDurationMs - elapsedMs, 0)
      );
    }

    return () => {
      cancelAnimationFrame(rafId);

      if (advanceTimer !== undefined) {
        window.clearTimeout(advanceTimer);
      }
    };
  }, [
    isLastStep,
    isPlaying,
    progressStore,
    stepIndex,
    stepRestartToken,
    steps,
    voicePreferences.enabled,
  ]);

  const narrationRestartTokenRef = useRef(stepRestartToken);

  useEffect(() => {
    let cancelled = false;
    const activeStep = steps[stepIndex];

    if (!isPlaying || !voicePreferences.enabled) {
      stopActiveNarration(isPlaying ? "voice disabled" : "paused");
    } else if (activeStep !== undefined) {
      narrationGenerationRef.current += 1;
      const generation = narrationGenerationRef.current;
      const restarted = narrationRestartTokenRef.current !== stepRestartToken;
      narrationRestartTokenRef.current = stepRestartToken;

      const isCancelled = () => generation !== narrationGenerationRef.current;

      const stepSentences = narrationSentences(
        steps[stepIndex]?.narration ?? ""
      );

      const firstSentenceIndex = stepSentenceOffsets[stepIndex] ?? 0;

      const nextGlobalSentenceIndex = restarted
        ? null
        : nextSentenceToSpeakRef.current;

      const startSentenceIndex =
        nextGlobalSentenceIndex !== null &&
        nextGlobalSentenceIndex >= firstSentenceIndex &&
        nextGlobalSentenceIndex <= firstSentenceIndex + stepSentences.length
          ? nextGlobalSentenceIndex - firstSentenceIndex
          : 0;

      progressStore.set(
        (startSentenceIndex / Math.max(stepSentences.length, 1)) * 100
      );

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
                progressStore.set(percent);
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

        if (stepIndex < steps.length - 1) {
          narrationLog("step complete -> next step");
          playInteractionCue("navigate", { emphasis: "subtle" });
          progressStore.set(0);
          setStepIndex((currentStepIndex) => currentStepIndex + 1);
        } else {
          narrationLog("lesson narration finished");
          progressStore.set(100);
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
    getNarrationChannel,
    isPlaying,
    progressStore,
    stepIndex,
    stepRestartToken,
    stepSentenceOffsets,
    steps,
    stopActiveNarration,
    voicePreferences,
  ]);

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

  const playback: GuidedExplanationPlayback = {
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
  };

  return playback;
}
