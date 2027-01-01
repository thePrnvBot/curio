import { Option } from "effect";
import { useEffect, useReducer, useRef, useState } from "react";

import type { PendingQuestions } from "@/utils/chat-schemas";

import {
  emptyWizardAnswers,
  formatWizardAnswers,
  wizardReducer,
} from "./chat-questions-state";

function progressDotClass(isAnswered: boolean, isCurrent: boolean) {
  if (isCurrent) {
    return "bg-foreground size-2 rounded-full";
  }

  if (isAnswered) {
    return "bg-brand size-2 rounded-full";
  }

  return "bg-muted-foreground/40 size-2 rounded-full";
}

function FreeTextAnswer({
  busy,
  initial,
  onAnswer,
}: {
  busy: boolean;
  initial: string;
  onAnswer: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  const trimmed = text.trim();
  const canSubmit = trimmed !== "" && !busy;

  return (
    <div className="mt-3 flex w-full items-center gap-2">
      <input
        aria-label="Write your own answer"
        className="border-border bg-background text-foreground placeholder:text-muted-foreground focus-visible:ring-ring w-full min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm leading-5 focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        disabled={busy}
        onChange={(event) => {
          setText(event.currentTarget.value);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return;
          }

          if (event.key === "Enter" && canSubmit) {
            event.preventDefault();
            onAnswer(text);
          }
        }}
        placeholder="Or write your own answer"
        type="text"
        value={text}
      />
      <button
        className="border-border text-muted-foreground hover:text-foreground hover:border-foreground/20 focus-visible:ring-ring shrink-0 rounded-lg border px-3 py-2 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
        disabled={!canSubmit}
        onClick={() => {
          onAnswer(text);
        }}
        type="button"
      >
        Send answer
      </button>
    </div>
  );
}

export function PendingQuestionsPanel({
  busy,
  onAnswered,
  pendingQuestions,
}: {
  busy: boolean;
  onAnswered: (answersText: string) => void;
  pendingQuestions: PendingQuestions;
}) {
  const { questions } = pendingQuestions;

  const [state, dispatch] = useReducer(
    (
      wizardState: ReturnType<typeof wizardReducer>,
      action: Parameters<typeof wizardReducer>[1]
    ) => wizardReducer(wizardState, action, questions.length),
    { kind: "answering", currentStep: 0, ...emptyWizardAnswers() }
  );

  const hasSentRef = useRef(false);
  useEffect(() => {
    if (state.kind === "answering") {
      hasSentRef.current = false;

      return;
    }

    if (hasSentRef.current) {
      return;
    }

    hasSentRef.current = true;
    // oxlint-disable-next-line react-doctor/no-pass-data-to-parent -- the questionnaire commits its answers to the chat send flow once submitted
    onAnswered(
      formatWizardAnswers(pendingQuestions, {
        freeTexts: state.freeTexts,
        picks: state.picks,
        skipped: state.skipped,
      })
    );
  }, [pendingQuestions, state, onAnswered]);

  const currentStep =
    state.kind === "answering" ? state.currentStep : questions.length - 1;

  const currentQuestion = questions[currentStep];
  const { picks } = state;
  const controlsDisabled = busy || state.kind === "submitted";
  const pickedChoiceIndex = Option.fromNullishOr(picks.get(currentStep));
  const questionHeadingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (currentQuestion !== undefined) {
      questionHeadingRef.current?.focus();
    }
  }, [currentQuestion]);

  if (currentQuestion === undefined) {
    return null;
  }

  function pickOption(optionIndex: number) {
    dispatch({ type: "pick", optionIndex });
  }

  return (
    <div
      className="flex min-h-72 w-full flex-col px-5 py-5"
      data-align="block-start"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <p className="text-muted-foreground min-w-0 text-sm leading-6 wrap-anywhere">
          {pendingQuestions.intro}
        </p>
        <output
          aria-live="polite"
          className="text-muted-foreground shrink-0 text-xs whitespace-nowrap tabular-nums"
        >
          {state.kind === "submitted"
            ? "Sending answers…"
            : `Question ${currentStep + 1} of ${questions.length}`}
        </output>
      </div>

      <div className="max-h-64 min-h-48 w-full flex-1 overflow-y-auto overscroll-none pr-1">
        <h3
          className="text-foreground w-full text-lg leading-snug font-medium wrap-anywhere outline-none"
          ref={questionHeadingRef}
          tabIndex={-1}
        >
          {currentQuestion.question}
        </h3>
        <div className="mt-3 flex w-full flex-col gap-2">
          {currentQuestion.options.map((option, optionIndex) => {
            const isPicked = Option.match(pickedChoiceIndex, {
              onNone: () => false,
              onSome: (pickedOptionIndex) => pickedOptionIndex === optionIndex,
            });

            return (
              <button
                aria-pressed={isPicked}
                className={`${
                  isPicked
                    ? "bg-primary text-primary-foreground border-primary/60"
                    : "hover:bg-muted hover:text-foreground text-muted-foreground border-border transition-colors"
                } focus-visible:ring-ring w-full rounded-lg border px-4 py-3 text-left text-sm font-medium wrap-anywhere focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50`}
                disabled={controlsDisabled}
                key={`${optionIndex}-${option}`}
                onClick={() => {
                  pickOption(optionIndex);
                }}
                type="button"
              >
                {option}
              </button>
            );
          })}
        </div>
        <FreeTextAnswer
          busy={controlsDisabled}
          initial={state.freeTexts.get(currentStep) ?? ""}
          key={currentStep}
          onAnswer={(text) => {
            dispatch({ type: "answer-free-text", text });
          }}
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-md px-2 py-1 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
            disabled={currentStep === 0 || controlsDisabled}
            onClick={() => {
              dispatch({ type: "back" });
            }}
            type="button"
          >
            Back
          </button>
          <button
            className="text-muted-foreground/80 hover:text-foreground focus-visible:ring-ring rounded-md px-2 py-1 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
            disabled={controlsDisabled}
            onClick={() => {
              dispatch({ type: "skip" });
            }}
            type="button"
          >
            Skip this question
          </button>
        </div>
        <div
          aria-hidden="true"
          className="flex max-w-full flex-wrap items-center gap-1.5"
        >
          {questions.map((question, questionIndex) => {
            const isAnswered =
              picks.has(questionIndex) ||
              state.freeTexts.has(questionIndex) ||
              state.skipped.has(questionIndex);

            const isCurrent = questionIndex === currentStep;

            return (
              <span
                className={progressDotClass(isAnswered, isCurrent)}
                key={`${questionIndex}-${question.question}`}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
