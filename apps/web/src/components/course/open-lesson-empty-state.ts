import type { LessonEmptyState } from "@/components/course/lesson-content-views";
import type { OpenLessonQueueState } from "@/components/course/lesson-empty-reason";
import { openLessonEmptyReason } from "@/components/course/lesson-empty-reason";

export function resolveOpenLessonEmptyState({
  contentIsNull,
  coursePollStalled,
  generationFailed,
  onRefresh,
  onRetryGeneration,
  queueState,
}: {
  readonly contentIsNull: boolean;
  readonly coursePollStalled: boolean;
  readonly generationFailed: boolean;
  readonly onRefresh: () => void;
  readonly onRetryGeneration: () => void;
  readonly queueState: OpenLessonQueueState;
}) {
  const emptyReason = openLessonEmptyReason({
    contentIsNull,
    coursePollStalled,
    generationFailed,
    queueState,
  });

  let emptyState: LessonEmptyState | undefined;

  if (emptyReason === null) {
    emptyState = undefined;
  } else if (
    emptyReason === "queue-failed" ||
    emptyReason === "generation-failed"
  ) {
    emptyState = {
      onRetryGeneration,
      reason: emptyReason,
    };
  } else if (emptyReason === "stalled") {
    emptyState = { onRefresh, reason: "stalled" };
  } else {
    emptyState = { reason: emptyReason };
  }

  return emptyState;
}
