import { MissingCourseNotice } from "@/components/course/course-page-skeletons";

export function CourseQueryError({
  courseIsMissing,
  isRetrying,
  onRetry,
}: {
  courseIsMissing: boolean;
  isRetrying: boolean;
  onRetry: () => void;
}) {
  return (
    <MissingCourseNotice
      description={
        courseIsMissing
          ? "This course does not exist or is not available."
          : "The course could not be loaded. Check your connection and try again."
      }
      isRetrying={isRetrying}
      onRetry={courseIsMissing ? undefined : onRetry}
      title={courseIsMissing ? "Course not found" : "Could not load the course"}
    />
  );
}
