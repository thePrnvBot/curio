import { isTRPCClientError } from "@trpc/client";

/** A course with no lessons is still being filled, just like a course with
 * lesson skeletons. Only a non-empty, fully filled course can stop polling. */
export function courseNeedsContentPolling(detail: {
  readonly sections: readonly {
    readonly lessons: readonly { readonly hasContent: boolean }[];
  }[];
}): boolean {
  const lessons = detail.sections.flatMap((section) => section.lessons);
  return lessons.length === 0 || lessons.some((lesson) => !lesson.hasContent);
}

/** Only an API NOT_FOUND proves that the course is missing. Network failures
 * and other tRPC failures remain retryable query errors. */
export function isCourseNotFoundError(error: unknown): boolean {
  return isTRPCClientError(error) && error.data?.code === "NOT_FOUND";
}
