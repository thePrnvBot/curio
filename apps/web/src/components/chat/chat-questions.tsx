import { ASK_USER_TOOL_NAME } from "@curio/api/infrastructure/ask-user-tool";
import { isToolUIPart } from "ai";
import type { UIMessage } from "ai";
import { Option } from "effect";
import { useEffect, useReducer, useRef, useState } from "react";

import { toPendingQuestions } from "@/utils/chat-schemas";
import type { PendingQuestions } from "@/utils/chat-schemas";

import {
  emptyWizardAnswers,
  formatWizardAnswers,
  wizardReducer,
} from "./chat-questions-state";

export function extractPendingQuestions(
  messages: readonly UIMessage[]
): Option.Option<PendingQuestions> {
  // The panel only applies to the most recent exchange: a questionnaire on
  // an earlier assistant message is considered answered/stale, regardless
  // of how the parts look.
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

function progressDotClass(isAnswered: boolean, isCurrent: boolean): string {
  if (isCurrent) {
    return "bg-foreground size-2 rounded-full";
  }
  if (isAnswered) {
    return "bg-brand size-2 rounded-full";
  }
  return "bg-muted-foreground/40 size-2 rounded-full";
}

/**
 * The free-text escape hatch under the option list. Remounts per step
 * (`key`), seeding from any free answer already recorded for that step so
 * going back restores what the learner typed.
 */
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
        className="border-border bg-background text-foreground focus-visible:ring-ring w-full min-w-0 flex-1 rounded-lg border px-3 py-2 text-[13px] leading-5 focus-visible:ring-2 focus-visible:outline-none"
        onChange={(event) => {
          setText(event.currentTarget.value);
        }}
        onKeyDown={(event) => {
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
        className="border-border text-muted-foreground hover:text-foreground hover:border-foreground/20 focus-visible:ring-ring shrink-0 rounded-lg border px-3 py-2 text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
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
  // Submission is sent exactly once per wizard run: onAnswered identities can
  // change every render upstream, so the sent-flag (not the callback) gates it.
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
  const pickedChoiceIndex = Option.fromNullishOr(picks.get(currentStep));
  const questionHeadingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (currentQuestion !== undefined) {
      questionHeadingRef.current?.focus();
    }
  }, [currentQuestion]);

  if (currentQuestion === undefined) {
    // A malformed or superseded question set collapses instead of rendering
    // an empty stage; the transcript keeps the Director's text.
    return null;
  }

  function pickOption(optionIndex: number): void {
    dispatch({ type: "pick", optionIndex });
  }

  return (
    // data-align="block-start" tells the wrapping InputGroup this render owns
    // the whole input area - without it the group stays h-7 tall and clips
    // the questionnaire (the textarea unlock is unavailable in this state).
    <div
      className="flex min-h-[280px] w-full flex-col px-5 py-5"
      data-align="block-start"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <p className="text-muted-foreground text-[13px] leading-6">
          {pendingQuestions.intro}
        </p>
        <output
          aria-live="polite"
          className="text-muted-foreground shrink-0 text-xs tabular-nums"
        >
          {state.kind === "submitted"
            ? "Sending answers…"
            : `Question ${currentStep + 1} of ${questions.length}`}
        </output>
      </div>

      {/* Fixed-size stage: the header and progress row stay put while
        stepping, and longer question/option sets scroll inside the reserved
        box instead of shifting the surrounding input. */}
      <div className="min-h-[190px] w-full flex-1 [scrollbar-width:thin] overflow-y-auto overscroll-none pr-1">
        <h3
          className="text-foreground w-full text-base font-medium outline-none"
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
                } focus-visible:ring-ring w-full rounded-lg border px-4 py-3 text-left text-[14px] font-medium focus-visible:ring-2 focus-visible:outline-none`}
                disabled={busy}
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
          busy={busy}
          initial={state.freeTexts.get(currentStep) ?? ""}
          key={currentStep}
          onAnswer={(text) => {
            dispatch({ type: "answer-free-text", text });
          }}
        />
      </div>

      <div className="mt-4 flex items-center justify-between">
        <div className="flex items-center gap-1">
          <button
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-md px-2 py-1 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
            disabled={currentStep === 0 || busy}
            onClick={() => {
              dispatch({ type: "back" });
            }}
            type="button"
          >
            Back
          </button>
          <button
            className="text-muted-foreground/80 hover:text-foreground focus-visible:ring-ring rounded-md px-2 py-1 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
            disabled={busy}
            onClick={() => {
              dispatch({ type: "skip" });
            }}
            type="button"
          >
            Skip this question
          </button>
        </div>
        <div
          className="flex items-center gap-1.5"
          aria-label={`Question ${currentStep + 1} of ${questions.length}`}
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
                key={question.question}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
