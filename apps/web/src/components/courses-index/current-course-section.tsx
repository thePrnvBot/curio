import { Link } from "@tanstack/react-router";
import { ArrowUpRightIcon } from "lucide-react";

import { ProgressFromZero } from "@/components/animated-progress";
import { SectionHeader } from "@/components/page-layout";

import { CourseCardArt } from "./course-card-art";
import { progressPercent } from "./section-shared";
import type { CourseSummaryView } from "./section-shared";

function CurrentCourseCard({
  activeCourse,
}: {
  activeCourse: CourseSummaryView;
}) {
  const percent = progressPercent(activeCourse);

  return (
    <Link
      className="surface-card group hover:border-foreground/20 focus-visible:ring-ring grid overflow-hidden transition duration-200 ease-out focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset sm:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]"
      data-cue="navigate"
      params={{ courseId: activeCourse.id }}
      to="/courses/$courseId"
    >
      <div className="border-border relative aspect-[16/9] w-full border-b sm:aspect-auto sm:min-h-52 sm:border-r sm:border-b-0">
        <CourseCardArt active />
      </div>

      <div className="flex flex-col justify-between gap-8 p-6 sm:p-7">
        <div>
          <div className="flex items-start justify-between gap-4">
            <p className="section-label">Continue where you left off</p>
            <ArrowUpRightIcon
              aria-hidden="true"
              className="text-muted-foreground group-hover:text-primary size-4 shrink-0 transition-colors"
            />
          </div>
          <span className="mt-3 line-clamp-2 text-2xl font-medium tracking-tight break-words">
            {activeCourse.title}
          </span>
          <p className="text-muted-foreground mt-1.5 text-sm">
            {`${activeCourse.completedLessonCount} of ${activeCourse.lessonCount} lessons complete`}
          </p>
        </div>

        <div>
          <div className="text-muted-foreground flex items-baseline justify-between gap-4 text-xs">
            <span>In progress</span>
            <span className="text-foreground font-mono tabular-nums">
              {`${activeCourse.completedLessonCount}/${activeCourse.lessonCount}`}
            </span>
          </div>
          <ProgressFromZero
            className="bg-muted mt-2 h-1 w-full"
            label={`Course progress: ${percent}%`}
            percent={percent}
          />
        </div>
      </div>
    </Link>
  );
}

export function CurrentCourseSection({
  activeCourse,
  empty,
}: {
  activeCourse: CourseSummaryView | null;
  empty: React.ReactNode;
}) {
  return (
    <section>
      <SectionHeader>Currently learning</SectionHeader>
      {activeCourse === null ? (
        empty
      ) : (
        <CurrentCourseCard activeCourse={activeCourse} />
      )}
    </section>
  );
}
