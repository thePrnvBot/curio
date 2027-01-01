import { Button } from "@curio/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { BadgeShowcaseSection } from "@/components/courses-index/badge-showcase";
import {
  EmptyActiveCourseCard,
  EmptyBadgeShowcase,
  EmptyCourseGrid,
} from "@/components/courses-index/course-empty-views";
import { CourseListSection } from "@/components/courses-index/course-list";
import { CurrentCourseSection } from "@/components/courses-index/current-course-section";
import type {
  CourseBadgeView,
  CourseSummaryView,
} from "@/components/courses-index/section-shared";
import { PageContainer, PageHeader } from "@/components/page-layout";
import { CoursesPageSkeleton } from "@/components/page-skeletons";
import { createRouteHead } from "@/utils/route-head";
import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/_app/courses/")({
  component: CoursesRoute,
  loader: async ({ context }) => {
    await Promise.allSettled([
      context.queryClient.query(context.trpc.courses.list.queryOptions()),
      context.queryClient.query(context.trpc.courses.listBadges.queryOptions()),
    ]);
  },
  head: createRouteHead({
    description:
      "Courses the Director built for you, with progress that picks up where you left off.",
    title: "Courses",
  }),
  pendingComponent: CoursesPageSkeleton,
});

function CoursesRoute() {
  const trpc = useTRPC();
  const coursesQuery = useQuery(trpc.courses.list.queryOptions());
  const badgesQuery = useQuery(trpc.courses.listBadges.queryOptions());

  const coursesLoading = coursesQuery.isPending;
  const badgesLoading = badgesQuery.isPending;

  if (coursesLoading || badgesLoading) {
    return <CoursesPageSkeleton />;
  }

  if (coursesQuery.isError || badgesQuery.isError) {
    const failure = coursesQuery.error ?? badgesQuery.error;
    const isRetrying = coursesQuery.isRefetching || badgesQuery.isRefetching;

    return (
      <div className="-mt-14 min-h-0 flex-1 overflow-y-auto overscroll-none">
        <PageContainer className="pt-20">
          <PageHeader
            description="Courses the Director built for you, with progress that picks up where you left off."
            title="Courses"
          />
          <div className="surface-card flex min-w-0 flex-col items-start gap-3 p-6">
            <div className="min-w-0 space-y-1" role="alert">
              <p className="text-base font-medium">
                Could not load your courses
              </p>
              <p className="text-muted-foreground max-w-prose text-sm leading-6 break-words">
                {failure?.message ?? "The server did not answer. Try again."}
              </p>
            </div>
            <Button
              aria-busy={isRetrying}
              disabled={isRetrying}
              onClick={() => {
                void coursesQuery.refetch();
                void badgesQuery.refetch();
              }}
              size="sm"
              variant="outline"
            >
              {isRetrying ? "Retrying…" : "Retry"}
            </Button>
          </div>
        </PageContainer>
      </div>
    );
  }

  const courses: CourseSummaryView[] = coursesQuery.data ?? [];

  const badges: CourseBadgeView[] = (badgesQuery.data ?? []).map((badge) => ({
    id: badge.id,
    label: badge.label,
  }));

  const activeCourse =
    courses.find((course) => course.status === "active") ?? null;

  return (
    <div className="-mt-14 min-h-0 flex-1 overflow-y-auto overscroll-none">
      <PageContainer className="pt-20">
        <PageHeader
          description="Courses the Director built for you, with progress that picks up where you left off."
          title="Courses"
        />

        <div className="space-y-10">
          <CurrentCourseSection
            activeCourse={activeCourse}
            empty={<EmptyActiveCourseCard />}
          />
          <CourseListSection
            activeCourseId={activeCourse?.id ?? null}
            courses={courses}
            empty={<EmptyCourseGrid />}
          />
          <BadgeShowcaseSection
            badges={badges}
            empty={<EmptyBadgeShowcase />}
          />
        </div>
      </PageContainer>
    </div>
  );
}
