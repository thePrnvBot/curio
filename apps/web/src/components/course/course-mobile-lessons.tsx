import { ChevronDownIcon } from "lucide-react";
import { useRef } from "react";

import type {
  CourseSidebarSection,
  CourseSummary,
  LessonLike,
} from "./course-lesson-model";
import { CourseOutlineSections } from "./course-outline-sections";

export function CourseMobileLessons({
  course,
  flatLessons,
  goToLesson,
  sections,
  selectedLessonId,
}: {
  course: CourseSummary;
  flatLessons: readonly LessonLike[];
  goToLesson: (lessonId: string | null) => void;
  sections: readonly CourseSidebarSection[];
  selectedLessonId: string | null;
}) {
  const mobileLessonsRef = useRef<HTMLDetailsElement | null>(null);

  function goToLessonFromMobile(nextLessonId: string | null) {
    if (mobileLessonsRef.current !== null) {
      mobileLessonsRef.current.open = false;
    }

    goToLesson(nextLessonId);
  }

  return (
    <details
      className="group border-border/70 bg-sidebar mx-4 mt-4 rounded-xl border px-4 py-3 md:hidden"
      ref={mobileLessonsRef}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <span>Course lessons</span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">
            {`${course.completedLessonCount}/${course.lessonCount}`}
          </span>
          <ChevronDownIcon
            aria-hidden="true"
            className="text-muted-foreground size-4 transition-transform duration-200 group-open:rotate-180"
          />
        </span>
      </summary>
      <CourseOutlineSections
        className="mt-3 space-y-4"
        flatLessons={flatLessons}
        goToLesson={goToLessonFromMobile}
        sections={sections}
        selectedLessonId={selectedLessonId}
      />
    </details>
  );
}
