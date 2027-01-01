// oxlint-disable react/iframe-missing-sandbox -- the lesson video is a cross-origin YouTube frame, which requires allow-scripts + allow-same-origin to play and still cannot reach our origin
import type {
  LessonContent,
  VideoLessonContent,
} from "@curio/api/domain/course";
import { Button } from "@curio/ui/components/button";
import { FlipCard } from "@curio/ui/components/micro/flip-card";
import { CheckIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { MessageResponse } from "@/components/lazy-markdown";

import { toEmbeddableVideo } from "./lesson-video";

const CREDENTIALLESS_EMBED_PROPS = { credentialless: "" } as const;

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

function LessonEmptyView({ emptyState }: { emptyState: LessonEmptyState }) {
  if (emptyState.reason === "generating") {
    return (
      <div className="surface-card flex flex-col items-center gap-1.5 p-6 text-center">
        <p className="flex items-center gap-2 text-base leading-snug font-medium tracking-tight">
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
        <p className="text-base leading-snug font-medium tracking-tight">
          Couldn&apos;t queue this lesson
        </p>
        <p className="text-muted-foreground text-sm">
          The Director didn&apos;t start writing it. Try queueing it again.
        </p>
        {emptyState.onRetryGeneration === undefined ? null : (
          <Button
            className="mt-2"
            onClick={() => {
              emptyState.onRetryGeneration?.();
            }}
            variant="outline"
          >
            Try queueing again
          </Button>
        )}
      </div>
    );
  }

  if (emptyState.reason === "generation-failed") {
    return (
      <div className="surface-card flex flex-col items-center gap-1.5 p-6 text-center">
        <p className="text-base leading-snug font-medium tracking-tight">
          Couldn&apos;t write this lesson
        </p>
        <p className="text-muted-foreground text-sm">
          The Director ran into a problem while writing it. Try generating it
          again.
        </p>
        {emptyState.onRetryGeneration === undefined ? null : (
          <Button
            className="mt-2"
            onClick={() => {
              emptyState.onRetryGeneration?.();
            }}
            variant="outline"
          >
            Try generating again
          </Button>
        )}
      </div>
    );
  }

  if (emptyState.reason === "stalled") {
    return (
      <div className="surface-card flex flex-col items-center gap-1.5 p-6 text-center">
        <p className="text-base leading-snug font-medium tracking-tight">
          Still generating — check back or refresh
        </p>
        <p className="text-muted-foreground text-sm">
          This lesson is taking longer than usual, so the page stopped checking
          automatically. Refresh to pick up the latest.
        </p>
        {emptyState.onRefresh === undefined ? null : (
          <Button
            className="mt-2"
            onClick={() => {
              emptyState.onRefresh?.();
            }}
            variant="outline"
          >
            Refresh now
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="surface-card p-6 text-center">
      <p className="text-base leading-snug font-medium tracking-tight">
        This lesson has no content yet
      </p>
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

function answerIndexFor(question: RecapQuestion) {
  if (!Number.isFinite(question.answerIndex)) {
    return 0;
  }

  return Math.min(
    Math.max(Math.round(question.answerIndex), 0),
    question.options.length - 1
  );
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

function LessonContentNotice({
  description,
  title,
}: {
  readonly description: string;
  readonly title: string;
}) {
  return (
    <output className="surface-card block p-6 text-center">
      <span className="block text-base leading-snug font-medium tracking-tight">
        {title}
      </span>
      <span className="text-muted-foreground mt-1 block text-sm">
        {description}
      </span>
    </output>
  );
}

function recapStatusText({
  allAnswered,
  allCorrect,
  answeredCount,
  checked,
  correctCount,
  questionCount,
}: {
  allAnswered: boolean;
  allCorrect: boolean;
  answeredCount: number;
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

  if (answeredCount > 0) {
    return `${answeredCount} of ${questionCount} answered - pick an option for every question`;
  }

  return "Pick an option for every question";
}

function RecapExerciseView(props: { questions: readonly RecapQuestion[] }) {
  const [pickedOptions, setPickedOptions] = useState<
    Record<number, number | undefined>
  >({});

  const [checked, setChecked] = useState(false);
  const focusSummaryRef = useRef(false);
  const focusFirstQuestionRef = useRef(false);
  const firstOptionRef = useRef<HTMLInputElement | null>(null);
  const statusTextRef = useRef<HTMLOutputElement | null>(null);

  useEffect(() => {
    if (checked && focusSummaryRef.current) {
      focusSummaryRef.current = false;
      statusTextRef.current?.focus();
    }

    if (!checked && focusFirstQuestionRef.current) {
      focusFirstQuestionRef.current = false;
      firstOptionRef.current?.focus();
    }
  }, [checked]);

  const questions = props.questions.filter(
    (question) => question.options.length > 0
  );

  let answeredCount = 0;

  for (const [questionIndex] of questions.entries()) {
    if (pickedOptions[questionIndex] !== undefined) {
      answeredCount += 1;
    }
  }

  const allAnswered =
    questions.length > 0 && answeredCount === questions.length;

  const correctCount = checked
    ? questions.filter(
        (question, questionIndex) =>
          pickedOptions[questionIndex] === answerIndexFor(question)
      ).length
    : 0;

  const allCorrect = checked && correctCount === questions.length;

  function resetAnswers() {
    focusFirstQuestionRef.current = true;
    setPickedOptions({});
    setChecked(false);
  }

  const statusText = recapStatusText({
    allAnswered,
    allCorrect,
    answeredCount,
    checked,
    correctCount,
    questionCount: questions.length,
  });

  if (questions.length === 0) {
    return (
      <LessonContentNotice
        description={
          props.questions.length === 0
            ? "The Director didn't include any recap questions in this lesson."
            : "The recap questions don't include any answer options yet."
        }
        title="No recap questions yet"
      />
    );
  }

  return (
    <div className="space-y-4">
      {questions.map((question, questionIndex) => {
        const pickedOption = pickedOptions[questionIndex];
        const answerIndex = answerIndexFor(question);
        const isPickedCorrect = pickedOption === answerIndex;
        const explanation = question.explanation?.trim() ?? "";

        return (
          <section
            aria-labelledby={`recap-question-${questionIndex}`}
            className="surface-card p-5"
            key={`${question.prompt}-${questionIndex}`}
          >
            <div className="flex items-start justify-between gap-3">
              <p
                className="min-w-0 flex-1 text-base leading-snug font-medium wrap-anywhere"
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
                    isAnswer: optionIndex === answerIndex,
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
                    ref={
                      questionIndex === 0 && optionIndex === 0
                        ? firstOptionRef
                        : undefined
                    }
                    type="radio"
                  />
                  <span className="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap">
                    {option}
                  </span>
                  {checked && optionIndex === answerIndex && (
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
                <p className="text-destructive text-sm font-semibold">
                  {explanation.length > 0 ? "Why not" : "Not quite"}
                </p>
                <p className="text-muted-foreground mt-0.5 text-sm leading-relaxed wrap-anywhere">
                  {explanation.length > 0
                    ? explanation
                    : "Revisit the lesson above and try a fresh take."}
                </p>
              </div>
            )}
          </section>
        );
      })}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
        <output
          className={`${allCorrect ? "text-brand" : "text-muted-foreground"} focus-visible:ring-ring rounded-sm text-sm focus-visible:ring-2 focus-visible:outline-none`}
          ref={statusTextRef}
          tabIndex={-1}
        >
          {statusText}
        </output>
        <div className="flex items-center gap-2">
          {checked && !allCorrect ? (
            <Button onClick={resetAnswers} variant="outline">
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
            >
              Check answers
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function VideoLessonView({ content }: { content: VideoLessonContent }) {
  const videoUrl = content.videoUrl?.trim() ?? "";
  const hasMissingVideo = videoUrl === "";
  const video = hasMissingVideo ? null : toEmbeddableVideo(videoUrl);
  const hasUnplayableVideo = !hasMissingVideo && video === null;
  const hasNotes = content.body.trim() !== "";

  return (
    <div className="space-y-6">
      {video?.kind === "file" && (
        <video
          className="bg-muted aspect-video w-full rounded-xl border"
          controls
          playsInline
          preload="metadata"
          src={video.url}
        >
          <track kind="captions" />
          Your browser can’t play this video.
        </video>
      )}
      {video?.kind === "iframe" && (
        <iframe
          {...CREDENTIALLESS_EMBED_PROPS}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          className="aspect-video w-full rounded-xl border"
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          src={video.url}
          title="Lesson video"
        />
      )}
      {hasMissingVideo && (
        <LessonContentNotice
          description={
            hasNotes
              ? "The Director didn't attach a video to this lesson. The notes below still cover the topic."
              : "The Director didn't attach a video to this lesson."
          }
          title="No video in this lesson"
        />
      )}
      {hasUnplayableVideo && (
        <div className="surface-card p-6 text-center" role="alert">
          <p className="text-base leading-snug font-medium tracking-tight">
            This video can’t be played
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            {hasNotes
              ? "The lesson links to a video that isn’t embeddable. The notes below are still available."
              : "The lesson links to a video that isn’t embeddable."}
          </p>
        </div>
      )}
      {hasNotes ? (
        <div className="text-base leading-7 [&_p]:my-4">
          <MessageResponse>{content.body}</MessageResponse>
        </div>
      ) : null}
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
          {content.body.trim() === "" ? null : (
            <div className="text-base leading-7 [&_p]:my-4">
              <MessageResponse>{content.body}</MessageResponse>
            </div>
          )}
          {content.html.trim() === "" ? (
            <LessonContentNotice
              description="The animation for this lesson didn't render any content."
              title="This animation is unavailable"
            />
          ) : (
            <iframe
              className="lesson-animation-frame bg-background max-h-[70vh] w-full rounded-xl border"
              sandbox="allow-scripts allow-forms"
              srcDoc={content.html}
              title="Interactive animation"
            />
          )}
        </div>
      );
    }

    case "cards": {
      return (
        <div className="space-y-6">
          {content.body !== undefined && content.body.trim() !== "" && (
            <div className="text-base leading-7 [&_p]:my-4">
              <MessageResponse>{content.body}</MessageResponse>
            </div>
          )}
          {content.cards.length === 0 ? (
            <LessonContentNotice
              description="The Director didn't include any cards in this lesson."
              title="No cards yet"
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {content.cards.map((card, cardIndex) => (
                <FlipCard
                  back={
                    <>
                      <p className="text-base leading-snug font-medium tracking-tight wrap-anywhere md:text-lg">
                        {card.title}
                      </p>
                      <div className="text-muted-foreground mt-2 text-sm leading-6">
                        <MessageResponse>{card.body}</MessageResponse>
                      </div>
                    </>
                  }
                  front={
                    <div className="flex h-full min-w-0 flex-col">
                      <p className="text-base leading-snug font-medium tracking-tight wrap-anywhere md:text-lg">
                        {card.title}
                      </p>
                      <p className="text-muted-foreground mt-2 text-sm leading-6">
                        Use the button below to reveal the explanation.
                      </p>
                    </div>
                  }
                  key={`${card.title}-${cardIndex}`}
                  label={card.title}
                />
              ))}
            </div>
          )}
        </div>
      );
    }

    case "recap": {
      return <RecapExerciseView questions={content.questions} />;
    }

    case "video": {
      return <VideoLessonView content={content} />;
    }

    case "guided-explanation": {
      return (
        <LessonContentNotice
          description="This guided explanation couldn't be opened in the player."
          title="This explanation is unavailable"
        />
      );
    }

    default: {
      return (
        <LessonContentNotice
          description="This lesson uses a format that isn’t supported in the app yet."
          title="This lesson format isn’t available"
        />
      );
    }
  }
}
