
const MIN_WORD_WEIGHT = 1;

const SPEAK_BASE_WEIGHT = 1;

const SENTENCE_PAUSE_WEIGHT = 3;
const CLAUSE_PAUSE_WEIGHT = 1.5;

const BOUNDARY_EPSILON = 1e-9;

const SENTENCE_END_PATTERN = /[.!?]$/u;
const CLAUSE_END_PATTERN = /[,;:]$/u;
const NON_WORD_PATTERN = /[^\p{L}\p{N}]/gu;

/** The spoken words of one sentence, punctuation kept on the word it follows
 * so the transcript renders back the original text. */
export function narrationWords(sentence: string) {
  return sentence
    .trim()
    .split(/\s+/u)
    .filter((word) => word.length > 0);
}

function pauseWeight(word: string) {
  if (SENTENCE_END_PATTERN.test(word)) {
    return SENTENCE_PAUSE_WEIGHT;
  }

  if (CLAUSE_END_PATTERN.test(word)) {
    return CLAUSE_PAUSE_WEIGHT;
  }

  return 0;
}

function wordWeight(word: string) {
  const spoken = word.replaceAll(NON_WORD_PATTERN, "").length;

  return (
    Math.max(MIN_WORD_WEIGHT, spoken + SPEAK_BASE_WEIGHT) + pauseWeight(word)
  );
}

/** Relative time each word takes inside one sentence. */
export function narrationWordWeights(words: readonly string[]) {
  return words.map((word) => wordWeight(word));
}

/**
 * The word being spoken at `fraction` (0..1) through a sentence.
 *
 * Returns 0 for an empty sentence so callers stay total; sentences that reach
 * here are already non-empty (see `narrationSentences`).
 */
export function activeWordIndex(words: readonly string[], fraction: number) {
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
}) {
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
