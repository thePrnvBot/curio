import { Skeleton } from "@curio/ui/components/skeleton";

import { PageContainer } from "@/components/page-layout";

/**
 * Universal full-page skeleton shown while a route's async gate resolves,
 * for any page that has no section-specific skeleton of its own.
 */
export function AppPageSkeleton() {
  return (
    <>
      <output className="sr-only">Loading page…</output>
      <PageContainer width="narrow" aria-hidden="true">
        <div className="mb-10 flex items-start justify-between gap-3">
          <div className="space-y-3">
            <Skeleton className="h-7 w-40" />
            <Skeleton className="h-4 w-64" />
          </div>
          <Skeleton className="size-8" rounding="full" />
        </div>
        <div className="space-y-8">
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-24" rounding="xl" />
            <Skeleton className="h-24" rounding="xl" />
          </div>
          <div className="surface-card p-6">
            <Skeleton className="h-4 w-28" />
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <Skeleton className="h-8" />
              <Skeleton className="h-8" />
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Skeleton className="h-8" />
              <Skeleton className="h-8" />
            </div>
          </div>
          <div className="surface-card p-6">
            <Skeleton className="h-4 w-36" />
            <div className="mt-5 space-y-2.5">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          </div>
        </div>
      </PageContainer>
    </>
  );
}

/** Layout-faithful skeleton for Settings: same scroll frame, container width,
 * header, section nav and stacked settings groups as the live page. */
export function SettingsPageSkeleton() {
  return (
    <div className="-mt-14 min-h-0 flex-1 overflow-y-auto overscroll-none">
      <output className="sr-only">Loading settings…</output>
      <PageContainer aria-hidden="true" className="pt-20">
        <div className="mb-10">
          <Skeleton className="h-8 w-32" />
        </div>
        <div className="grid items-start gap-5 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8">
          <div className="bg-card border-border/80 space-y-1.5 rounded-lg border p-1.5">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
          <div className="space-y-5 lg:space-y-6">
            {[0, 1, 2].map((group) => (
              <div className="surface-card overflow-hidden" key={group}>
                <div className="bg-muted/25 border-border/80 border-b px-5 py-4">
                  <Skeleton className="h-4 w-24" />
                </div>
                <div className="space-y-5 p-5">
                  <div className="grid gap-3 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-8 w-60 max-w-full" />
                  </div>
                  <div className="grid gap-3 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-8 w-full" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </PageContainer>
    </div>
  );
}

const COURSES_SKELETON_CARDS = [0, 1, 2];
const COURSES_SKELETON_BADGES = [0, 1, 2, 3, 4, 5, 6, 7];

/** Layout-faithful skeleton for the Courses tab: same container, heading,
 * section headers and section compositions as the live page (progress card,
 * course card grid, badge medal row), so the real page swaps in without
 * any jump. */
export function CoursesPageSkeleton() {
  return (
    <div className="-mt-14 min-h-0 flex-1 overflow-y-auto overscroll-none">
      <output className="sr-only">Loading courses…</output>
      <PageContainer aria-hidden="true" className="pt-20">
        <div className="mb-10 space-y-3">
          <Skeleton className="h-7 w-28" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>

        <div className="space-y-10">
          <div>
            <Skeleton className="mb-4 h-3 w-40" />
            <div className="surface-card grid overflow-hidden sm:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
              <div className="border-border/70 relative aspect-[16/9] w-full border-b sm:aspect-auto sm:min-h-44 sm:border-r sm:border-b-0">
                <Skeleton className="absolute inset-0" rounding="none" />
              </div>
              <div className="flex flex-col justify-between gap-8 p-5">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-4">
                    <Skeleton className="h-3 w-40" />
                    <Skeleton className="size-4" rounding="sm" />
                  </div>
                  <Skeleton className="h-5 w-56" />
                  <Skeleton className="h-3 w-32" />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <Skeleton className="h-3 w-16" />
                    <Skeleton className="h-3 w-8" />
                  </div>
                  <Skeleton className="mt-2 h-1 w-full" rounding="full" />
                </div>
              </div>
            </div>
          </div>

          <div>
            <Skeleton className="mb-4 h-3 w-28" />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {COURSES_SKELETON_CARDS.map((card) => (
                <div className="surface-card overflow-hidden" key={card}>
                  <div className="border-border/70 relative aspect-[16/10] w-full border-b">
                    <Skeleton className="absolute inset-0" rounding="none" />
                  </div>
                  <div className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <Skeleton className="h-4 w-4/5" />
                      <Skeleton className="h-5 w-16" rounding="full" />
                    </div>
                    <Skeleton className="h-3 w-1/2" />
                    <Skeleton className="h-1 w-full" rounding="full" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <Skeleton className="mb-4 h-3 w-32" />
            <div className="surface-card p-5">
              <div className="flex flex-wrap gap-x-7 gap-y-5">
                {COURSES_SKELETON_BADGES.map((medal) => (
                  <div
                    className="flex w-16 flex-col items-center gap-2"
                    key={medal}
                  >
                    <Skeleton className="size-14" rounding="full" />
                    <Skeleton className="h-3 w-12" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </PageContainer>
    </div>
  );
}
