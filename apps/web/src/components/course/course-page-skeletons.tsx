import { Button } from "@curio/ui/components/button";
import { Skeleton } from "@curio/ui/components/skeleton";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

export function LessonContentSkeleton() {
  return (
    <div aria-busy="true" className="space-y-4">
      <output className="sr-only">Loading lesson…</output>
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-10 w-3/4" />
      <div className="space-y-2 pt-4">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <Skeleton className="mt-6 aspect-video w-full" rounding="xl" />
    </div>
  );
}

export function CoursePageSkeleton() {
  return (
    <div
      aria-busy="true"
      className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] md:grid-cols-[280px_minmax(0,1fr)]"
    >
      <output className="sr-only">Loading course…</output>
      <div className="bg-sidebar border-border hidden space-y-7 border-r px-4 py-5 md:block">
        <Skeleton className="h-4 w-24" />
        <div className="space-y-2">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-1 w-full" />
        </div>
        <div className="space-y-2">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </div>
      </div>
      <div className="min-w-0">
        <div className="border-border/70 bg-sidebar mx-4 mt-4 flex items-center justify-between rounded-xl border px-4 py-3 md:hidden">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-3 w-12" />
        </div>
        <div className="mx-auto max-w-3xl px-6 py-10 lg:py-12">
          <LessonContentSkeleton />
        </div>
      </div>
    </div>
  );
}

export function MissingCourseNotice(props: {
  description: string;
  isRetrying?: boolean;
  onRetry?: (() => void) | undefined;
  title: string;
}) {
  const retryButtonRef = useRef<HTMLButtonElement | null>(null);
  const wasRetryingRef = useRef(props.isRetrying === true);

  useEffect(() => {
    const isRetrying = props.isRetrying === true;

    if (wasRetryingRef.current && !isRetrying) {
      retryButtonRef.current?.focus();
    }

    wasRetryingRef.current = isRetrying;
  }, [props.isRetrying]);

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center px-6">
      <div className="text-center">
        <h1 className="text-2xl font-medium tracking-tight">{props.title}</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          {props.description}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          {props.onRetry === undefined ? null : (
            <Button
              aria-busy={props.isRetrying}
              disabled={props.isRetrying}
              onClick={props.onRetry}
              ref={retryButtonRef}
            >
              {props.isRetrying === true ? "Retrying…" : "Retry"}
            </Button>
          )}
          <Button
            render={<Link to="/courses" />}
            variant={props.onRetry === undefined ? "default" : "outline"}
          >
            Back to courses
          </Button>
        </div>
      </div>
    </div>
  );
}
