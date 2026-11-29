/** Internal state machine for the pending-questions wizard. */

/** Answers collected while stepping through the questionnaire. */
export interface WizardAnswers {
  /** Chosen option index per question step. */
  readonly picks: ReadonlyMap<number, number>;
  /** Free-text answers per question step. */
  readonly freeTexts: ReadonlyMap<number, string>;
  /** Steps the learner chose to skip. */
  readonly skipped: ReadonlySet<number>;
}

export type WizardState =
  | ({
      readonly kind: "answering";
      readonly currentStep: number;
    } & WizardAnswers)
  | ({ readonly kind: "submitted" } & WizardAnswers);

export type WizardAction =
  | { readonly type: "pick"; readonly optionIndex: number }
  | { readonly type: "answer-free-text"; readonly text: string }
  | { readonly type: "skip" }
  | { readonly type: "back" }
  | { readonly type: "reset" };

/** Rendered answer for a step the learner chose to skip. */
export const SKIPPED_ANSWER_TEXT = "Skipped";

export function emptyWizardAnswers(): WizardAnswers {
  return { freeTexts: new Map(), picks: new Map(), skipped: new Set() };
}

function dropMapKey<K, V>(map: ReadonlyMap<K, V>, key: K): ReadonlyMap<K, V> {
  if (!map.has(key)) {
    return map;
  }
  const next = new Map(map);
  next.delete(key);
  return next;
}

function dropSetItem(
  set: ReadonlySet<number>,
  item: number
): ReadonlySet<number> {
  if (!set.has(item)) {
    return set;
  }
  const next = new Set(set);
  next.delete(item);
  return next;
}

/**
 * Each step holds exactly one answer kind: recording a pick, free text or
 * skip clears the other two for that step, so going back and answering
 * differently never mixes answers.
 */
function replaceStepAnswer(
  answers: WizardAnswers,
  step: number,
  updated:
    | { readonly kind: "pick"; readonly optionIndex: number }
    | { readonly kind: "free-text"; readonly text: string }
    | { readonly kind: "skip" }
): WizardAnswers {
  switch (updated.kind) {
    case "pick": {
      return {
        freeTexts: dropMapKey(answers.freeTexts, step),
        picks: new Map([...answers.picks, [step, updated.optionIndex]]),
        skipped: dropSetItem(answers.skipped, step),
      };
    }
    case "free-text": {
      return {
        freeTexts: new Map([...answers.freeTexts, [step, updated.text]]),
        picks: dropMapKey(answers.picks, step),
        skipped: dropSetItem(answers.skipped, step),
      };
    }
    case "skip": {
      return {
        freeTexts: dropMapKey(answers.freeTexts, step),
        picks: dropMapKey(answers.picks, step),
        skipped: new Set([...answers.skipped, step]),
      };
    }
    default: {
      // The union above is closed; this branch only documents exhaustiveness.
      updated satisfies never;
      return answers;
    }
  }
}

function advanceWizard(
  state: Extract<WizardState, { kind: "answering" }>,
  questionCount: number,
  answers: WizardAnswers
): WizardState {
  if (state.currentStep >= questionCount - 1) {
    return { kind: "submitted", ...answers };
  }
  return {
    kind: "answering",
    currentStep: state.currentStep + 1,
    ...answers,
  };
}

export function wizardReducer(
  state: WizardState,
  action: WizardAction,
  questionCount: number
): WizardState {
  switch (state.kind) {
    case "answering": {
      const step = state.currentStep;
      if (action.type === "pick") {
        return advanceWizard(
          state,
          questionCount,
          replaceStepAnswer(state, step, {
            kind: "pick",
            optionIndex: action.optionIndex,
          })
        );
      }
      if (action.type === "answer-free-text") {
        const trimmed = action.text.trim();
        if (trimmed === "") {
          return state;
        }
        return advanceWizard(
          state,
          questionCount,
          replaceStepAnswer(state, step, {
            kind: "free-text",
            text: trimmed,
          })
        );
      }
      if (action.type === "skip") {
        return advanceWizard(
          state,
          questionCount,
          replaceStepAnswer(state, step, { kind: "skip" })
        );
      }
      if (action.type === "back") {
        return {
          kind: "answering",
          currentStep: Math.max(state.currentStep - 1, 0),
          freeTexts: state.freeTexts,
          picks: state.picks,
          skipped: state.skipped,
        };
      }
      break;
    }
    case "submitted": {
      if (action.type === "reset") {
        return { kind: "answering", currentStep: 0, ...emptyWizardAnswers() };
      }
      break;
    }
    default: {
      return state;
    }
  }
  return state;
}

/** The displayed answer for one step, or an empty string when unanswered. */
function answerTextFor(
  question: { readonly options: readonly string[] },
  answers: WizardAnswers,
  questionIndex: number
): string {
  const pickedOptionIndex = answers.picks.get(questionIndex);
  if (pickedOptionIndex !== undefined) {
    return question.options[pickedOptionIndex] ?? "";
  }
  const freeText = answers.freeTexts.get(questionIndex);
  if (freeText !== undefined) {
    return freeText;
  }
  return answers.skipped.has(questionIndex) ? SKIPPED_ANSWER_TEXT : "";
}

/** Formats the collected answers into the text the chat expects. */
export function formatWizardAnswers(
  pendingQuestions: {
    readonly intro: string;
    readonly questions: readonly {
      readonly question: string;
      readonly options: readonly string[];
    }[];
  },
  answers: WizardAnswers
): string {
  const answerLines = pendingQuestions.questions.map(
    (question, questionIndex) => {
      const answer = answerTextFor(question, answers, questionIndex);
      return `- ${question.question}: ${answer}`;
    }
  );
  return [pendingQuestions.intro, ...answerLines].join("\n");
}
