/**
 * Word-level pacing for guided explanation narration.
 *
 * Effect Institute anchors every visual change to the spoken word using audio
 * alignment timings. Curio synthesizes narration sentence by sentence in the
 * browser, so the player already knows how far through a step's narration the
 * voice is. This module distributes that fraction across the words of the
 * current sentence so the transcript can light up word by word instead of
 * sentence by sentence.
 *
 * The weights mirror the institute's estimate: longer words take longer to
 * say, and punctuation buys a pause. They only decide WHICH word is active
 * inside a window whose length the audio really measured, so a rough estimate
 * is enough - it cannot accumulate drift the way a per-step clock does.
 */

/** Every word keeps some time, even a bare "a". */
const MIN_WORD_WEIGHT = 1;

/** Fixed cost of saying a word at all, on top of one unit per character. */
const SPEAK_BASE_WEIGHT = 1;

/** A full stop is a breath; a comma is a half breath. */
const SENTENCE_PAUSE_WEIGHT = 3;
const CLAUSE_PAUSE_WEIGHT = 1.5;

/** Guards against float noise when a percentage is multiplied back by the
 * sentence count: 100/3 * 3 rarely lands on an exact integer. */
const BOUNDARY_EPSILON = 1e-9;

const SENTENCE_END_PATTERN = /[.!?]$/u;
const CLAUSE_END_PATTERN = /[,;:]$/u;
const NON_WORD_PATTERN = /[^\p{L}\p{N}]/gu;

/** The spoken words of one sentence, punctuation kept on the word it follows
 * so the transcript renders back the original text. */
export function narrationWords(sentence: string): string[] {
  return sentence
    .trim()
    .split(/\s+/u)
    .filter((word) => word.length > 0);
}

/** Pause bought by the punctuation a word ends on. */
function pauseWeight(word: string): number {
  if (SENTENCE_END_PATTERN.test(word)) {
    return SENTENCE_PAUSE_WEIGHT;
  }
  if (CLAUSE_END_PATTERN.test(word)) {
    return CLAUSE_PAUSE_WEIGHT;
  }
  return 0;
}

/** How long this word occupies the narration window, relative to its peers. */
function wordWeight(word: string): number {
  const spoken = word.replaceAll(NON_WORD_PATTERN, "").length;
  return (
    Math.max(MIN_WORD_WEIGHT, spoken + SPEAK_BASE_WEIGHT) + pauseWeight(word)
  );
}

/** Relative time each word takes inside one sentence. */
export function narrationWordWeights(words: readonly string[]): number[] {
  return words.map((word) => wordWeight(word));
}

/**
 * The word being spoken at `fraction` (0..1) through a sentence.
 *
 * Returns 0 for an empty sentence so callers stay total; sentences that reach
 * here are already non-empty (see `narrationSentences`).
 */
export function activeWordIndex(
  words: readonly string[],
  fraction: number
): number {
  if (words.length === 0) {
    return 0;
  }
  const weights = narrationWordWeights(words);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const clamped = Number.isFinite(fraction)
    ? Math.min(Math.max(fraction, 0), 1)
    : 0;
  const target = clamped * total;
  let spoken = 0;
  for (const [index, weight] of weights.entries()) {
    spoken += weight;
    if (target < spoken) {
      return index;
    }
  }
  // Exactly at the end of the sentence: the last word is still the one on
  // screen while its audio finishes.
  return words.length - 1;
}

/** Where the narration is inside one step: which sentence and which word. */
export interface ActiveNarrationPosition {
  /** 0-based sentence index within the step. */
  readonly sentenceIndex: number;
  /** 0-based word index within that sentence. */
  readonly wordIndex: number;
}

/** Sentences of one step, already split into words. */
export type StepSentenceWords = readonly (readonly string[])[];

/**
 * Resolve the active word of a step from its playback fraction.
 *
 * The step's progress is uniform across its sentences (the voice loop reports
 * `(completed lines + line fraction) / line count`), so the sentence can be
 * read from the same number the progress bar shows. `settledSentenceIndex`
 * carries the sentence the voice loop has actually started speaking: it can
 * lead the fraction by a frame, so it wins for the sentence and the word
 * fraction is only trusted when the two agree.
 */
export function activeNarrationPosition(options: {
  readonly progressPercent: number;
  readonly sentences: StepSentenceWords;
  readonly settledSentenceIndex: number | null;
}): ActiveNarrationPosition | null {
  const { progressPercent, sentences, settledSentenceIndex } = options;
  const sentenceCount = sentences.length;
  if (sentenceCount === 0) {
    return null;
  }
  const progress = Number.isFinite(progressPercent)
    ? Math.min(Math.max(progressPercent, 0), 100)
    : 0;
  const linePosition = (progress / 100) * sentenceCount;
  const derivedSentence = Math.min(
    Math.floor(linePosition + BOUNDARY_EPSILON),
    sentenceCount - 1
  );
  const settled =
    settledSentenceIndex !== null &&
    settledSentenceIndex >= 0 &&
    settledSentenceIndex < sentenceCount
      ? settledSentenceIndex
      : null;
  const sentenceIndex = settled ?? derivedSentence;
  const fraction =
    settled === null || settled === derivedSentence
      ? Math.min(Math.max(linePosition - derivedSentence, 0), 1)
      : 0;
  return {
    sentenceIndex,
    wordIndex: activeWordIndex(sentences[sentenceIndex] ?? [], fraction),
  };
}
