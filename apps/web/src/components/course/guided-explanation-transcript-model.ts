import type { GuidedExplanationStep } from "@curio/api/domain/course";

import { narrationSentences } from "./guided-explanation-timing";
import { narrationWords } from "./guided-explanation-words";

export interface TranscriptSentence {
  readonly startWordIndex: number;
  readonly stepIndex: number;
  readonly text: string;
  readonly words: readonly string[];
}

export interface TranscriptModel {
  readonly sentences: TranscriptSentence[];
  readonly wordsByStep: (readonly (readonly string[])[])[];
}

export interface TranscriptModule {
  readonly endStep: number;
  readonly startStep: number;
}

export const EMPTY_TRANSCRIPT_MODULE: TranscriptModule = {
  endStep: 0,
  startStep: 0,
};

export function buildTranscriptModel(
  steps: readonly GuidedExplanationStep[]
) {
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
}

/** Splits a long transcript into sub-lessons of roughly 900 narrated
 * characters so the reader can page through long explanations. */
export function buildTranscriptModules(
  steps: readonly GuidedExplanationStep[]
) {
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
}
