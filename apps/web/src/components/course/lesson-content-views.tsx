// oxlint-disable react/iframe-missing-sandbox -- the lesson video is a cross-origin YouTube frame, which requires allow-scripts + allow-same-origin to play and still cannot reach our origin
import type { LessonContent } from "@curio/api/domain/course";
import { MessageResponse } from "@curio/ui/components/ai-elements/message";
import { Button } from "@curio/ui/components/button";
import { FlipCard } from "@curio/ui/components/micro/flip-card";
import { CheckIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { toEmbeddableVideo } from "./lesson-video";

/** Why a lesson's content is missing, so the empty state tells the truth
 * instead of guessing at one explanation for every gap. */
export type LessonEmptyReason =
  | "generating"
  | "queue-failed"
  | "generation-failed"
  | "stalled"
  | "legacy";

export interface LessonEmptyState {
  readonly reason: LessonEmptyReason;
  /** Queue the Director's generation run again ("queue-failed" / "generation-failed"). */
  readonly onRetryGeneration?: () => void;
  /** Refetch the course structure now ("stalled"). */
  readonly onRefresh?: () => void;
}

function LessonEmptyView({
  emptyState,
}: {
  emptyState: LessonEmptyState;
}) {
  if (emptyState.reason === "generating") {
    return (
      <div className="surface-card flex flex-col items-center gap-1.5 p-6 text-center">
        <p className="flex items-center gap-2 font-medium">
          <span
            aria-hidden="true"
            className="bg-brand size-2 shrink-0 rounded-full motion-safe:animate-pulse"
          />
          The Director is still writing this lesson
        </p>
        <p className="text-muted-foreground text-sm">
          It will appear here as it lands — keep this page open or check back
          shortly.
        </p>
      </div>
    );
  }

  if (emptyState.reason === "queue-failed") {
    return (
      <div className="surface-card flex flex-col items-center gap-1.5 p-6 text-center">
        <p className="font-medium">Couldn&apos;t queue this lesson</p>
        <p className="text-muted-foreground text-sm">
          The Director didn&apos;t start writing it. Try queueing it again.
        </p>
        <Button
          className="mt-2"
          onClick={() => {
            emptyState.onRetryGeneration?.();
          }}
          size="sm"
          variant="outline"
        >
          Try queueing again
        </Button>
      </div>
    );
  }

  if (emptyState.reason === "generation-failed") {
    return (
      <div className="surface-card flex flex-col items-center gap-1.5 p-6 text-center">
        <p className="font-medium">Couldn&apos;t write this lesson</p>
        <p className="text-muted-foreground text-sm">
          The Director ran into a problem while writing it. Try generating it
          again.
        </p>
        <Button
          className="mt-2"
          onClick={() => {
            emptyState.onRetryGeneration?.();
          }}
          size="sm"
          variant="outline"
        >
          Try generating again
        </Button>
      </div>
    );
  }

  if (emptyState.reason === "stalled") {
    return (
      <div className="surface-card flex flex-col items-center gap-1.5 p-6 text-center">
        <p className="font-medium">Still generating — check back or refresh</p>
        <p className="text-muted-foreground text-sm">
          This lesson is taking longer than usual, so the page stopped checking
          automatically. Refresh to pick up the latest.
        </p>
        <Button
          className="mt-2"
          onClick={() => {
            emptyState.onRefresh?.();
          }}
          size="sm"
          variant="outline"
        >
          Refresh now
        </Button>
      </div>
    );
  }

  return (
    <div className="surface-card p-6 text-center">
      <p className="font-medium">This lesson has no content yet</p>
      <p className="text-muted-foreground mt-1 text-sm">
        It was created before the full course pages shipped. Ask the Director to
        rebuild it for finished content.
      </p>
    </div>
  );
}

interface RecapQuestion {
  readonly answerIndex: number;
  readonly explanation?: string | undefined;
  readonly options: readonly string[];
  readonly prompt: string;
}

const OPTION_BASE_CLASS =
  "flex w-full min-w-0 items-start justify-between gap-3 rounded-lg border px-3.5 py-3 text-left text-sm leading-6 transition-colors duration-150";

function optionClass({
  checked: isChecked,
  isPicked,
  isAnswer,
}: {
  checked: boolean;
  isPicked: boolean;
  isAnswer: boolean;
}) {
  if (isChecked) {
    if (isAnswer) {
      return `${OPTION_BASE_CLASS} border-brand/40 bg-brand/10 text-foreground`;
    }

    if (isPicked) {
      return `${OPTION_BASE_CLASS} border-destructive/50 bg-destructive/5 text-destructive`;
    }

    return `${OPTION_BASE_CLASS} text-muted-foreground`;
  }

  return isPicked
    ? `${OPTION_BASE_CLASS} border-brand/40 bg-brand/10 text-foreground`
    : `${OPTION_BASE_CLASS} text-foreground hover:border-foreground/20 hover:bg-muted/50`;
}

function recapStatusText({
  allAnswered,
  allCorrect,
  checked,
  correctCount,
  questionCount,
}: {
  allAnswered: boolean;
  allCorrect: boolean;
  checked: boolean;
  correctCount: number;
  questionCount: number;
}) {
  if (checked) {
    if (allCorrect) {
      return "All correct - move on when ready.";
    }

    return `${correctCount} of ${questionCount} correct`;
  }

  if (allAnswered) {
    return `${questionCount} question${
      questionCount === 1 ? "" : "s"
    } answered - ready to check`;
  }

  return "Pick an option for every question";
}

function RecapExerciseView(props: { questions: readonly RecapQuestion[] }) {
  const [pickedOptions, setPickedOptions] = useState<
    Record<number, number | undefined>
  >({});

  const [checked, setChecked] = useState(false);
  const focusSummaryRef = useRef(false);
  const statusTextRef = useRef<HTMLOutputElement | null>(null);

  useEffect(() => {
    if (checked && focusSummaryRef.current) {
      focusSummaryRef.current = false;
      statusTextRef.current?.focus();
    }
  }, [checked]);

  let allAnswered = true;

  for (
    let questionIndex = 0;
    questionIndex < props.questions.length;
    questionIndex += 1
  ) {
    if (pickedOptions[questionIndex] === undefined) {
      allAnswered = false;
      break;
    }
  }

  const correctCount = checked
    ? props.questions.filter(
        (question, questionIndex) =>
          pickedOptions[questionIndex] === question.answerIndex
      ).length
    : 0;

  const allCorrect = checked && correctCount === props.questions.length;

  function resetAnswers() {
    setPickedOptions({});
    setChecked(false);
  }

  const statusText = recapStatusText({
    allAnswered,
    allCorrect,
    checked,
    correctCount,
    questionCount: props.questions.length,
  });

  return (
    <div className="space-y-4">
      {props.questions.map((question, questionIndex) => {
        const pickedOption = pickedOptions[questionIndex];
        const isPickedCorrect = pickedOption === question.answerIndex;

        return (
          <section
            aria-labelledby={`recap-question-${questionIndex}`}
            className="surface-card p-5"
            key={`${question.prompt}-${questionIndex}`}
          >
            <div className="flex items-start justify-between gap-3">
              <p
                className="min-w-0 flex-1 text-sm font-medium wrap-anywhere"
                id={`recap-question-${questionIndex}`}
              >
                <span className="text-muted-foreground mr-2">
                  {questionIndex + 1}
                </span>
                {question.prompt}
              </p>
              {checked &&
                (isPickedCorrect ? (
                  <span className="bg-brand/10 text-brand flex size-6 shrink-0 items-center justify-center rounded-full">
                    <CheckIcon className="size-3.5" aria-hidden="true" />
                  </span>
                ) : (
                  <span className="border-destructive/40 bg-destructive/10 text-destructive flex size-6 shrink-0 items-center justify-center rounded-full border">
                    <XIcon className="size-3.5" aria-hidden="true" />
                  </span>
                ))}
            </div>
            <div
              aria-labelledby={`recap-question-${questionIndex}`}
              className="mt-3 space-y-2"
              role="radiogroup"
            >
              {question.options.map((option, optionIndex) => (
                <label
                  className={`${optionClass({
                    checked,
                    isPicked: pickedOption === optionIndex,
                    isAnswer: optionIndex === question.answerIndex,
                  })} focus-within:ring-ring focus-within:ring-2 focus-within:outline-none`}
                  key={`${question.prompt}-option-${optionIndex}`}
                >
                  <input
                    checked={pickedOption === optionIndex}
                    className="sr-only"
                    disabled={checked}
                    name={`recap-question-${questionIndex}`}
                    onChange={() => {
                      setPickedOptions({
                        ...pickedOptions,
                        [questionIndex]: optionIndex,
                      });
                    }}
                    type="radio"
                  />
                  <span className="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap">
                    {option}
                  </span>
                  {checked && optionIndex === question.answerIndex && (
                    <span className="text-muted-foreground shrink-0 pt-0.5 text-xs font-medium">
                      correct
                    </span>
                  )}
                  {checked &&
                    pickedOption === optionIndex &&
                    !isPickedCorrect && (
                      <span className="text-muted-foreground shrink-0 pt-0.5 text-xs font-medium">
                        your answer
                      </span>
                    )}
                </label>
              ))}
            </div>
            {checked && pickedOption !== undefined && !isPickedCorrect && (
              <div className="border-destructive/30 bg-destructive/5 mt-3 rounded-lg border-l-3 px-3.5 py-2.5">
                <p className="text-destructive text-xs font-semibold">
                  {question.explanation !== undefined &&
                  question.explanation.length > 0
                    ? "Why not"
                    : "Not quite"}
                </p>
                <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed wrap-anywhere">
                  {question.explanation ??
                    "Revisit the lesson above and try a fresh take."}
                </p>
              </div>
            )}
          </section>
        );
      })}

      <div className="mt-3 flex items-center justify-between gap-4">
        <output
          className="text-muted-foreground focus-visible:ring-ring rounded-sm text-xs focus-visible:ring-2 focus-visible:outline-none"
          ref={statusTextRef}
          tabIndex={-1}
        >
          {statusText}
        </output>
        <div className="flex items-center gap-2">
          {checked && !allCorrect ? (
            <Button onClick={resetAnswers} size="sm" variant="outline">
              Try again
            </Button>
          ) : null}
          {checked ? null : (
            <Button
              disabled={!allAnswered}
              onClick={() => {
                focusSummaryRef.current = true;
                setChecked(true);
              }}
              size="sm"
            >
              Check answers
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export function LessonContentView(props: {
  /** How to explain a lesson with no content yet. The route supplies the
   * reason it believes applies; omitted falls back to the common case
   * (the Director is writing the lesson right now). */
  emptyState?: LessonEmptyState | undefined;
  lesson: {
    readonly completed: boolean;
    readonly content: LessonContent | null;
    readonly id: string;
    readonly kind: string;
    readonly position: number;
    readonly title: string;
  };
}) {
  const {
    lesson: { content },
  } = props;

  if (content === null) {
    return (
      <LessonEmptyView
        emptyState={props.emptyState ?? { reason: "generating" }}
      />
    );
  }

  switch (content.kind) {
    case "animation": {
      return (
        <div className="space-y-6">
          <div className="text-base leading-7 [&_p]:my-4">
            <MessageResponse>{content.body}</MessageResponse>
          </div>
          <iframe
            className="lesson-animation-frame bg-background w-full rounded-xl border"
            sandbox="allow-scripts allow-forms"
            srcDoc={content.html}
            title="Interactive animation"
          />
        </div>
      );
    }

    case "cards": {
      return (
        <div className="space-y-6">
          {content.body !== undefined && (
            <div className="text-base leading-7 [&_p]:my-4">
              <MessageResponse>{content.body}</MessageResponse>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {content.cards.map((card) => (
              <FlipCard
                back={
                  <>
                    <p className="text-sm font-medium">{card.title}</p>
                    <div className="text-muted-foreground mt-2 text-sm leading-6">
                      <MessageResponse>{card.body}</MessageResponse>
                    </div>
                  </>
                }
                front={
                  <div className="flex h-full flex-col">
                    <p className="text-sm font-medium">{card.title}</p>
                    <p className="text-muted-foreground mt-2 text-xs">
                      Tap to reveal the explanation
                    </p>
                  </div>
                }
                key={card.title}
                label={card.title}
              />
            ))}
          </div>
        </div>
      );
    }

    case "recap": {
      return <RecapExerciseView questions={content.questions} />;
    }

    case "video": {
      const video =
        content.videoUrl === undefined
          ? null
          : toEmbeddableVideo(content.videoUrl);

      return (
        <div className="space-y-6">
          {video?.kind === "file" && (
            <video
              className="bg-muted aspect-video w-full rounded-xl border"
              controls
              preload="metadata"
              src={video.url}
            >
              <track kind="captions" />
            </video>
          )}
          {video?.kind === "iframe" && (
            <iframe
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              className="aspect-video w-full rounded-xl border"
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
              src={video.url}
              title="Lesson video"
            />
          )}
          <div className="text-base leading-7 [&_p]:my-4">
            <MessageResponse>{content.body}</MessageResponse>
          </div>
        </div>
      );
    }

    case "guided-explanation": {
      return null;
    }

    default: {
      return null;
    }
  }
}
