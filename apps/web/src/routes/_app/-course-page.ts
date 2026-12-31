import { isTRPCClientError } from "@trpc/client";
import { z } from "zod";

/** A course with no lessons is still being filled, just like a course with
 * lesson skeletons. Only a non-empty, fully filled course can stop polling. */
export function courseNeedsContentPolling(detail: {
  readonly sections: readonly {
    readonly lessons: readonly {
      readonly generationFailed: boolean;
      readonly hasContent: boolean;
    }[];
  }[];
}) {
  const lessons = detail.sections.flatMap((section) => section.lessons);

  if (lessons.length === 0) {
    return true;
  }

  return lessons.some(
    (lesson) => !lesson.hasContent && !lesson.generationFailed
  );
}

/** Only an API NOT_FOUND proves that the course is missing. Network failures
 * and other tRPC failures remain retryable query errors. */
export interface CourseQueryFailure {
  readonly message: string;
}

export function isCourseNotFoundError(error: CourseQueryFailure | null) {
  if (error === null) {
    return false;
  }

  const errorPayload = isTRPCClientError(error)
    ? z
        .object({ data: z.object({ code: z.string() }) })
        .safeParse(error)
    : null;

  return (
    errorPayload?.success === true &&
    errorPayload.data.data.code === "NOT_FOUND"
  );
}
