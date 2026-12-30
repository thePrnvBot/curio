
import { ASK_USER_TOOL_NAME } from "@curio/api/infrastructure/ask-user-tool";
import { isToolUIPart } from "ai";
import type { UIMessage } from "ai";
import { Option } from "effect";

import { toPendingQuestions } from "@/utils/chat-schemas";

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

export function extractPendingQuestions(messages: readonly UIMessage[]) {
  const latestMessage = messages.at(-1);

  if (latestMessage?.role !== "assistant") {
    return Option.none();
  }

  for (const part of latestMessage.parts) {
    if (
      isToolUIPart(part) &&
      part.type === `tool-${ASK_USER_TOOL_NAME}` &&
      part.state !== "output-available" &&
      part.state !== "output-error" &&
      part.state !== "output-denied"
    ) {
      return toPendingQuestions(part.input);
    }
  }

  return Option.none();
}

/** Rendered answer for a step the learner chose to skip. */
export const SKIPPED_ANSWER_TEXT = "Skipped";

export function emptyWizardAnswers() {
  const answers: WizardAnswers = {
    freeTexts: new Map(),
    picks: new Map(),
    skipped: new Set(),
  };

  return answers;
}

function dropMapKey<K, V>(map: ReadonlyMap<K, V>, key: K) {
  if (!map.has(key)) {
    return map;
  }

  const next = new Map(map);
  next.delete(key);

  return next;
}

function dropSetItem(set: ReadonlySet<number>, item: number) {
  if (!set.has(item)) {
    return set;
  }

  const next = new Set(set);
  next.delete(item);

  return next;
}

function replaceStepAnswer(
  answers: WizardAnswers,
  step: number,
  updated:
    | { readonly kind: "pick"; readonly optionIndex: number }
    | { readonly kind: "free-text"; readonly text: string }
    | { readonly kind: "skip" }
) {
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
      updated satisfies never;

      return answers;
    }
  }
}

const advanceWizard: (
  state: Extract<WizardState, { kind: "answering" }>,
  questionCount: number,
  answers: WizardAnswers
) => WizardState = (state, questionCount, answers) => {
  if (state.currentStep >= questionCount - 1) {
    return { kind: "submitted", ...answers };
  }

  return {
    kind: "answering",
    currentStep: state.currentStep + 1,
    ...answers,
  };
};

export const wizardReducer: (
  state: WizardState,
  action: WizardAction,
  questionCount: number
) => WizardState = (state, action, questionCount) => {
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
};

function answerTextFor(
  question: { readonly options: readonly string[] },
  answers: WizardAnswers,
  questionIndex: number
) {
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
) {
  const answerLines = pendingQuestions.questions.map(
    (question, questionIndex) => {
      const answer = answerTextFor(question, answers, questionIndex);

      return `- ${question.question}: ${answer}`;
    }
  );

  return [pendingQuestions.intro, ...answerLines].join("\n");
}
