import type { LessonEmptyReason } from "./lesson-content-views";

/** How the open lesson's background generation is doing, so the
 * empty-content view can tell the truth instead of guessing. */
export type OpenLessonQueueState =
  | { readonly kind: "attempting" }
  | { readonly kind: "generating" }
  | { readonly kind: "queue-failed" }
  | { readonly kind: "not-generating" };

/** Which honest empty-content state the open lesson should show: `null` when
 * the lesson has content and no empty state is needed. Ordering matters — a
 * queue failure beats a stopped poll, which beats anything the fill flow
 * cannot explain. */
export function openLessonEmptyReason(input: {
  readonly contentIsNull: boolean;
  readonly coursePollStalled: boolean;
  readonly generationFailed: boolean;
  readonly queueState: OpenLessonQueueState;
}): LessonEmptyReason | null {
  if (!input.contentIsNull) {
    return null;
  }
  if (input.queueState.kind === "queue-failed") {
    return "queue-failed";
  }
  // While a request is in flight the server may not have cleared an older
  // failure marker yet; treat the fresh attempt as generating.
  if (input.queueState.kind === "attempting") {
    return "generating";
  }
  if (input.generationFailed) {
    return "generation-failed";
  }
  if (input.coursePollStalled) {
    return "stalled";
  }
  return input.queueState.kind === "not-generating" ? "legacy" : "generating";
}
