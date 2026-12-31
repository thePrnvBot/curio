import { Button } from "@curio/ui/components/button";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, PanelLeftCloseIcon } from "lucide-react";

import { ProgressFromZero } from "@/components/animated-progress";

import type {
  CourseSidebarSection,
  CourseSummary,
  LessonLike,
} from "./course-lesson-model";
import { CourseOutlineSections } from "./course-outline-sections";

export function CourseSidebar({
  course,
  flatLessons,
  goToLesson,
  onCollapse,
  progressPercent,
  sections,
  selectedLessonId,
}: {
  course: CourseSummary;
  flatLessons: readonly LessonLike[];
  goToLesson: (lessonId: string | null) => void;
  onCollapse: () => void;
  progressPercent: number;
  sections: readonly CourseSidebarSection[];
  selectedLessonId: string | null;
}) {
  return (
    <aside
      className="border-border/70 bg-sidebar overscroll-none md:h-full md:overflow-y-auto md:border-r"
      id="course-outline"
    >
      <div className="space-y-7 px-4 py-5">
        <div className="flex items-center justify-between gap-2">
          <Link
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-sm text-xs font-medium focus-visible:ring-2 focus-visible:outline-none"
            to="/courses"
          >
            <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
            All courses
          </Link>
          <Button
            aria-controls="course-outline"
            aria-expanded={true}
            aria-label="Collapse course outline"
            className="-mr-1.5"
            onClick={onCollapse}
            size="icon-sm"
            title="Collapse course outline"
            variant="ghost"
          >
            <PanelLeftCloseIcon aria-hidden="true" className="size-4" />
          </Button>
        </div>
        <div>
          <h1 className="text-base leading-snug font-semibold">
            {course.title}
          </h1>
          <div className="text-muted-foreground mt-1.5 flex items-baseline justify-between gap-3 text-xs">
            <span>
              {`${course.completedLessonCount} of ${course.lessonCount} lessons`}
            </span>
            <span className="text-foreground font-mono tabular-nums">
              {`${progressPercent}%`}
            </span>
          </div>
          <ProgressFromZero
            className="bg-muted mt-2 h-1 w-full"
            label={`Course progress: ${progressPercent}%`}
            percent={progressPercent}
          />
        </div>
        <CourseOutlineSections
          className="space-y-6"
          flatLessons={flatLessons}
          goToLesson={goToLesson}
          sections={sections}
          selectedLessonId={selectedLessonId}
        />
      </div>
    </aside>
  );
}
