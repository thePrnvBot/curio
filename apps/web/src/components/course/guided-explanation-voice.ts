import type { VoiceUtterance } from "@/utils/voice/voice-manager";
import { beginForegroundNarration } from "@/utils/voice/voice-manager";
import { narrationLog } from "@/utils/voice/voice-playback";

import { NARRATION_SENTENCE_GAP_MS, sleep } from "./guided-explanation-timing";

export interface SpeakStepOptions {
  readonly firstSentenceIndex: number;
  readonly isCancelled: () => boolean;
  readonly onSentenceFinished: (nextGlobalSentenceIndex: number) => void;
  readonly onPlaybackError?: ((error: unknown) => void) | undefined;
  readonly onProgress: (percent: number) => void;
  readonly onSentenceLit: (globalSentenceIndex: number) => void;
  readonly onUtteranceReady: (
    globalSentenceIndex: number,
    durationMs: number
  ) => void;
  readonly play: (utterance: VoiceUtterance) => Promise<void>;
  readonly sentences: readonly string[];
  readonly startSentenceIndex?: number | undefined;
  /** First sentence of the following step, synthesized during the last line. */
  readonly nextStepSentence?: string | undefined;
  readonly speakFallbackMs: number;
  readonly synthesize: (text: string) => Promise<VoiceUtterance | null>;
}

/** Speaks one step's lines in order, in full; resolves when the step's last
 * line ends (or immediately once cancelled). Only the first line can wait on
 * synthesis: the next line starts rendering while the current one plays, and
 * every line is cached afterwards. */
// oxlint-disable-next-line promise(avoid-new) -- none used; annotation anchor
export async function speakStepLines(options: SpeakStepOptions): Promise<void> {
  // Hold the foreground lane for the whole step (synthesis + playback) so the
  // site-wide prefetch sweep yields between lines instead of competing for the
  // single synthesis engine.
  const releaseNarration = beginForegroundNarration();
  const startSentenceIndex = Math.max(
    0,
    Math.min(options.startSentenceIndex ?? 0, options.sentences.length)
  );
  const progress = { completedLines: startSentenceIndex };
  const totalLines = Math.max(options.sentences.length, 1);
  let lookahead: Promise<VoiceUtterance | null> | null = null;
  let progressFrame: number | null = null;
  try {
    for (
      let index = startSentenceIndex;
      index < options.sentences.length;
      index += 1
    ) {
      if (options.isCancelled()) {
        return;
      }
      const globalSentenceIndex = options.firstSentenceIndex + index;
      options.onSentenceLit(globalSentenceIndex);
      // Lines are spoken in order; parallelizing would overlap the voices.
      // The lookahead only synthesizes the NEXT line while the current one
      // plays, so there is no silence between sentences of one step.
      // oxlint-disable-next-line no-await-in-loop
      const utterance = await (lookahead ??
        options.synthesize(options.sentences[index] ?? ""));
      lookahead = null;
      if (options.isCancelled()) {
        return;
      }
      if (utterance !== null) {
        options.onUtteranceReady(globalSentenceIndex, utterance.durationMs);
      }
      const nextSentence =
        options.sentences[index + 1] ??
        (index === options.sentences.length - 1
          ? options.nextStepSentence
          : undefined);
      if (nextSentence !== undefined && !options.isCancelled()) {
        // Rejections surface on the next await (the manager resolves null on
        // failure); catching here so an early cancel cannot raise an unhandled
        // rejection for a request we no longer need.
        lookahead = (async (): Promise<VoiceUtterance | null> => {
          try {
            return await options.synthesize(nextSentence);
          } catch {
            return null;
          }
        })();
      }
      const spokenMs = utterance?.durationMs ?? options.speakFallbackMs;
      const sentenceStartedAt = performance.now();
      // oxlint-disable-next-line no-loop-func -- one animation callback per active sentence
      const tick = (): void => {
        if (options.isCancelled()) {
          progressFrame = null;
          return;
        }
        const lineFraction = Math.min(
          (performance.now() - sentenceStartedAt) / spokenMs,
          1
        );
        options.onProgress(
          ((progress.completedLines + lineFraction) / totalLines) * 100
        );
        progressFrame = requestAnimationFrame(tick);
      };
      progressFrame = requestAnimationFrame(tick);
      if (utterance === null) {
        narrationLog(
          `sentence ${globalSentenceIndex + 1}: synthesis failed, holding estimated window`
        );
        // oxlint-disable-next-line no-await-in-loop
        await sleep(spokenMs);
      } else {
        narrationLog(
          `speaking sentence ${globalSentenceIndex + 1}:`,
          `bytes=${utterance.wav.byteLength}`,
          `durationMs=${utterance.durationMs}`
        );
        try {
          // oxlint-disable-next-line no-await-in-loop
          await options.play(utterance);
        } catch (error: unknown) {
          options.onPlaybackError?.(error);
          // Keep the visual/transcript timeline usable if the browser refuses
          // playback (for example, the audio context was suspended).
          // oxlint-disable-next-line no-await-in-loop
          await sleep(spokenMs);
        }
      }
      if (progressFrame !== null) {
        cancelAnimationFrame(progressFrame);
        progressFrame = null;
      }
      if (options.isCancelled()) {
        return;
      }
      progress.completedLines += 1;
      options.onSentenceFinished(globalSentenceIndex + 1);
      options.onProgress((progress.completedLines / totalLines) * 100);
      // oxlint-disable-next-line no-await-in-loop
      await sleep(NARRATION_SENTENCE_GAP_MS);
    }
  } finally {
    if (progressFrame !== null) {
      cancelAnimationFrame(progressFrame);
    }
    releaseNarration();
  }
}
