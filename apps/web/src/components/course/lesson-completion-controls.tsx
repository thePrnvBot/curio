import { Badge } from "@curio/ui/components/badge";
import { Button } from "@curio/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, ChevronRightIcon, LoaderCircleIcon } from "lucide-react";
import { useEffect, useReducer, useRef } from "react";
import { toast } from "sonner";

import { logger } from "@/utils/logger";
import { playInteractionCue } from "@/utils/sound";
import { useTRPC } from "@/utils/trpc";

import { completionReducer } from "./lesson-completion-state";

function completionCopy(input: {
  readonly completed: boolean;
  readonly isBusy: boolean;
  readonly isFinalLesson: boolean;
  readonly nextLessonTitle: string | null;
  readonly showError: boolean;
}) {
  let statusText = "Up next";

  if (input.completed) {
    statusText = "Lesson completed";
  } else if (input.isFinalLesson) {
    statusText = "Finish the course";
  }

  let buttonLabel = "Complete & continue";

  if (input.completed) {
    buttonLabel = input.isFinalLesson ? "Back to courses" : "Continue";
  } else if (input.isBusy) {
    buttonLabel = "Completing…";
  } else if (input.showError) {
    buttonLabel = "Try again";
  } else if (input.isFinalLesson) {
    buttonLabel = "Complete course";
  }

  let fallbackDescription = "Finish this lesson to move on";

  if (input.completed) {
    fallbackDescription = input.isFinalLesson
      ? "You've reached the end of this course"
      : "Continue to the next lesson when you're ready";
  } else if (input.isFinalLesson) {
    fallbackDescription = "Completing this lesson finishes the course";
  }

  return {
    buttonLabel,
    continuationDescription: input.nextLessonTitle ?? fallbackDescription,
    statusText,
  };
}

export function LessonCompletionControls(props: {
  completed: boolean;
  courseId: string;
  lessonId: string;
  nextLessonId: string | null;
  nextLessonTitle: string | null;
  onGoToLesson: (lessonId: string | null) => void;
  /** How far the block sits below the content above it; the article layout
   * uses the loose default, the player passes a tight one. */
  className?: string;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(completionReducer, { kind: "idle" });
  const actionButtonRef = useRef<HTMLButtonElement | null>(null);

  const completeLesson = useMutation(
    trpc.courses.completeLesson.mutationOptions()
  );

  useEffect(() => {
    if (state.kind === "error") {
      actionButtonRef.current?.focus();
    }
  }, [state.kind]);

  async function completeAndContinue() {
    if (props.completed || state.kind === "completed") {
      props.onGoToLesson(props.nextLessonId);

      return;
    }

    if (state.kind === "completing" || completeLesson.isPending) {
      return;
    }

    dispatch({ type: "start" });

    try {
      const result = await completeLesson.mutateAsync({
        courseId: props.courseId,
        lessonId: props.lessonId,
      });

      void queryClient.invalidateQueries({
        queryKey: trpc.courses.pathKey(),
      });

      const badgeLabel =
        result.badge !== undefined && result.badge !== null
          ? result.badge.label
          : null;

      if (badgeLabel === null) {
        playInteractionCue("success", { emphasis: "subtle" });
      } else {
        playInteractionCue("success", { emphasis: "strong" });
        toast.success(`New badge: ${badgeLabel}`);
      }

      dispatch({ type: "success", badgeLabel });
      props.onGoToLesson(props.nextLessonId);
    } catch (completionError: unknown) {
      logger.warn("Failed to complete course lesson", completionError);
      dispatch({ type: "error" });
      playInteractionCue("error", { emphasis: "subtle" });
      toast.error("Couldn't complete the lesson. Please try again.");
    }
  }

  const isCompleted = props.completed || state.kind === "completed";
  const isBusy = state.kind === "completing" || completeLesson.isPending;
  const isFinalLesson = props.nextLessonId === null;
  const earnedBadgeLabel = state.kind === "completed" ? state.badgeLabel : null;
  const showError = !isCompleted && state.kind === "error";

  const { buttonLabel, continuationDescription, statusText } = completionCopy({
    completed: isCompleted,
    isBusy,
    isFinalLesson,
    nextLessonTitle: props.nextLessonTitle,
    showError,
  });

  return (
    <div className={props.className ?? "mt-12 border-t pt-5"}>
      {earnedBadgeLabel !== null && (
        <div className="border-brand/25 bg-brand/5 mb-4 flex min-w-0 items-center gap-2 rounded-lg border px-4 py-3">
          <Badge variant="brand">New badge</Badge>
          <p className="min-w-0 text-sm font-medium wrap-anywhere">
            {earnedBadgeLabel}
          </p>
        </div>
      )}
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {props.completed ? (
              <span
                aria-hidden="true"
                className="bg-brand/15 text-brand flex size-4 shrink-0 items-center justify-center rounded-full"
              >
                <CheckIcon className="size-3" />
              </span>
            ) : null}
            <p className="text-base leading-snug font-medium">{statusText}</p>
          </div>
          <p className="text-muted-foreground mt-0.5 text-sm wrap-anywhere">
            {continuationDescription}
          </p>
          {showError ? (
            <p className="text-destructive mt-1 text-sm" role="alert">
              Couldn’t complete the lesson. Check your connection and try again.
            </p>
          ) : null}
        </div>
        <Button
          aria-busy={isBusy}
          className="shrink-0"
          disabled={isBusy}
          onClick={() => {
            void completeAndContinue();
          }}
          ref={actionButtonRef}
        >
          {buttonLabel}
          {isBusy ? (
            <LoaderCircleIcon
              aria-hidden="true"
              className="size-4 motion-safe:animate-spin"
            />
          ) : (
            <ChevronRightIcon className="size-4" aria-hidden="true" />
          )}
        </Button>
      </div>
    </div>
  );
}
