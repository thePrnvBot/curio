import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";

import { CollapsedCourseRail } from "@/components/course/collapsed-course-rail";
import { CourseMobileLessons } from "@/components/course/course-mobile-lessons";
import { CoursePageSkeleton } from "@/components/course/course-page-skeletons";
import { CourseQueryError } from "@/components/course/course-query-error";
import { CourseSidebar } from "@/components/course/course-sidebar";
import { LessonMainContent } from "@/components/course/lesson-main-content";
import { useCoursePageController } from "@/components/course/use-course-page-controller";
import { createRouteHead } from "@/utils/route-head";
import { playInteractionCue } from "@/utils/sound";

import { isCourseNotFoundError } from "./-course-page";

const courseSearchSchema = z.object({
  lesson: z.preprocess((value) => {
    const parsed = z.string().safeParse(value);

    return parsed.success && parsed.data.length > 0 ? parsed.data : undefined;
  }, z.string().min(1).optional()),
});

export const Route = createFileRoute("/_app/courses/$courseId")({
  validateSearch: courseSearchSchema,
  loader: async ({ context, params }) => {
    try {
      const courseDetail = await context.queryClient.query(
        context.trpc.courses.get.queryOptions({ courseId: params.courseId })
      );

      return { courseDetail };
    } catch {
      return { courseDetail: null };
    }
  },
  component: CoursePageRoute,
  head: ({ loaderData }) => {
    const course = loaderData?.courseDetail?.course;
    const description = course?.description ?? "";

    return createRouteHead({
      description:
        description === ""
          ? "Keep learning with a course the Director built for you."
          : description.slice(0, 300),
      title: course?.title ?? "Course",
    })();
  },
  pendingComponent: () => <CoursePageSkeleton />,
});

function CoursePageRoute() {
  const { courseId } = Route.useParams();
  const { lesson: requestedLessonId } = Route.useSearch();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [focusCollapseOnMount, setFocusCollapseOnMount] = useState(false);

  const {
    coursePollStalled,
    courseQuery,
    flatLessons,
    goToLesson,
    lessonQuery,
    lessonScrollRef,
    nextLesson,
    openLessonEmptyState,
    refreshCourse,
    sections,
    selectedLesson,
    selectedLessonId,
  } = useCoursePageController({ courseId, requestedLessonId });

  if (courseQuery.isPending) {
    return <CoursePageSkeleton />;
  }

  if (courseQuery.data === undefined) {
    return (
      <CourseQueryError
        courseIsMissing={isCourseNotFoundError(courseQuery.error)}
        isRetrying={courseQuery.isRefetching}
        onRetry={() => {
          void courseQuery.refetch();
        }}
      />
    );
  }

  const { course } = courseQuery.data;

  const progressPercent =
    course.lessonCount === 0
      ? 0
      : Math.min(
          Math.round((course.completedLessonCount / course.lessonCount) * 100),
          100
        );

  return (
    <div className="bg-background text-foreground flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div
        className={`course-grid-transition grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-hidden ${
          isSidebarCollapsed
            ? "md:grid-cols-[44px_minmax(0,1fr)]"
            : "md:grid-cols-[280px_minmax(0,1fr)]"
        }`}
      >
        {isSidebarCollapsed ? (
          <CollapsedCourseRail
            course={course}
            flatLessons={flatLessons}
            goToLesson={goToLesson}
            onExpand={() => {
              setIsSidebarCollapsed(false);
              setFocusCollapseOnMount(true);
            }}
            progressPercent={progressPercent}
            sections={sections}
            selectedLessonId={selectedLessonId}
          />
        ) : (
          <div className="hidden min-h-0 md:block">
            <CourseSidebar
              course={course}
              flatLessons={flatLessons}
              focusCollapseOnMount={focusCollapseOnMount}
              goToLesson={goToLesson}
              onCollapse={() => {
                playInteractionCue("toggle", { emphasis: "subtle" });
                setFocusCollapseOnMount(false);
                setIsSidebarCollapsed(true);
              }}
              progressPercent={progressPercent}
              sections={sections}
              selectedLessonId={selectedLessonId}
            />
          </div>
        )}

        <section
          aria-label={
            selectedLesson === undefined
              ? "Lessons"
              : `Lesson: ${selectedLesson.title}`
          }
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-none outline-none motion-safe:scroll-smooth"
          ref={lessonScrollRef}
          tabIndex={-1}
        >
          <CourseMobileLessons
            course={course}
            flatLessons={flatLessons}
            goToLesson={goToLesson}
            sections={sections}
            selectedLessonId={selectedLessonId}
          />
          <LessonMainContent
            courseId={courseId}
            coursePollStalled={coursePollStalled}
            emptyState={openLessonEmptyState}
            goToLesson={goToLesson}
            lessonData={lessonQuery.data}
            lessonIsError={lessonQuery.isError}
            lessonIsPending={lessonQuery.isPending}
            lessonIsRetrying={lessonQuery.isFetching && lessonQuery.isError}
            nextLesson={nextLesson}
            onRefreshCourse={refreshCourse}
            onRetryLesson={() => {
              void lessonQuery.refetch();
            }}
            selectedLessonId={selectedLessonId}
          />
        </section>
      </div>
    </div>
  );
}
