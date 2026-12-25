import type { CourseLessonKind, LessonContent } from "@curio/api/domain/course";
import { Button } from "@curio/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  ListIcon,
  LoaderCircleIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { ProgressFromZero } from "@/components/animated-progress";
import {
  CoursePageSkeleton,
  LessonContentSkeleton,
  MissingCourseNotice,
} from "@/components/course/course-page-skeletons";
import {
  coursePollInterval,
  courseProgressFingerprint,
} from "@/components/course/course-polling";
import { GuidedExplanationPlayer } from "@/components/course/guided-explanation-player";
import { LessonCompletionControls } from "@/components/course/lesson-completion-controls";
import { LessonContentView } from "@/components/course/lesson-content-views";
import type { LessonEmptyState } from "@/components/course/lesson-content-views";
import type { OpenLessonQueueState } from "@/components/course/lesson-empty-reason";
import { openLessonEmptyReason } from "@/components/course/lesson-empty-reason";
import { createRouteHead } from "@/utils/route-head";
import { playInteractionCue } from "@/utils/sound";
import { useTRPC } from "@/utils/trpc";

import { courseNeedsContentPolling, isCourseNotFoundError } from "./-course-page";

// `lesson` is kept only when it's a non-empty string; anything else (missing,
// empty, or a non-string value) falls back to undefined so the route picks the
// initial lesson itself.
const courseSearchSchema = z.object({
  lesson: z.preprocess(
    (value) =>
      typeof value === "string" && value.length > 0 ? value : undefined,
    z.string().min(1).optional()
  ),
});

export const Route = createFileRoute("/_auth/courses/$courseId")({
  component: CoursePageRoute,
  // Resolve the course once for both the head and the page's query cache, so
  // the structure is not fetched twice on navigation. Failures return null
  // instead of throwing: the page renders its own missing-course notice from
  // the cached query error.
  loader: async ({ context, params }) => {
    try {
      const courseDetail = await context.queryClient.ensureQueryData(
        context.trpc.courses.get.queryOptions({ courseId: params.courseId })
      );
      return { courseDetail };
    } catch {
      return { courseDetail: null };
    }
  },
  // The course's title and description feed the document head; a lookup
  // failure leaves the generic title and the page's own notice intact.
  head: ({ loaderData }) => {
    const course = loaderData?.courseDetail?.course;
    const description = course?.description ?? "";
    // createRouteHead builds the head function; call it through so the
    // router receives the head object itself, not the function.
    return createRouteHead({
      description:
        description === ""
          ? "Keep learning with a course the Director built for you."
          : description.slice(0, 300),
      title: course?.title ?? "Course",
    })();
  },
  // Skeleton over the orb while the course structure resolves on navigation
  pendingComponent: () => <CoursePageSkeleton />,
  validateSearch: courseSearchSchema,
});

interface LessonLike {
  readonly id: string;
  readonly kind: CourseLessonKind;
  readonly title: string;
  readonly position: number;
  readonly completed: boolean;
  readonly generationFailed: boolean;
  readonly hasContent: boolean;
}

interface CourseSidebarSection {
  readonly id?: string | null;
  readonly lessons: readonly LessonLike[];
  readonly title: string;
}

const LESSON_KIND_LABELS: Record<CourseLessonKind, string> = {
  video: "Video",
  cards: "Cards",
  animation: "Animation",
  recap: "Recap",
  "guided-explanation": "Guided explanation",
};

const EMPTY_SECTIONS: readonly CourseSidebarSection[] = [];

/** The server now carries the typed lesson-kind union, so no runtime re-parse
 * is needed; unknown legacy values are normalized in the API layer. */
function lessonKindLabel(kind: CourseLessonKind): string {
  return LESSON_KIND_LABELS[kind];
}

/** The single lesson the reader currently has open: first incomplete lesson,
 * falling back to the last lesson of the course. */
function pickInitialLesson(
  sections: readonly { lessons: readonly LessonLike[] }[]
): string | null {
  const allLessons = sections.flatMap((section) => section.lessons);
  const firstIncomplete = allLessons.find((lesson) => !lesson.completed);
  return firstIncomplete?.id ?? allLessons.at(-1)?.id ?? null;
}

/** Screen-reader status for a lesson row: the check circle is decorative, so
 * the words carry the state. Empty means no status worth announcing. */
function lessonScreenReaderStatus(lesson: LessonLike): string {
  if (lesson.completed) {
    return "Completed";
  }
  if (!lesson.hasContent) {
    return lesson.generationFailed ? "Generation failed" : "Queued";
  }
  return "";
}

function LessonListButton({
  flatLessons,
  goToLesson,
  lesson,
  selectedLessonId,
}: {
  flatLessons: readonly LessonLike[];
  goToLesson: (lessonId: string | null) => void;
  lesson: LessonLike;
  selectedLessonId: string | null;
}) {
  const isActive = lesson.id === selectedLessonId;
  return (
    <button
      aria-current={isActive ? "page" : undefined}
      className={
        isActive
          ? "bg-accent text-foreground focus-visible:ring-ring flex w-full flex-col gap-1 rounded-md px-2 py-1.5 text-left transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none"
          : "hover:bg-accent text-muted-foreground hover:text-foreground focus-visible:ring-ring flex w-full flex-col gap-1 rounded-md px-2 py-1.5 text-left transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none"
      }
      onClick={() => {
        // Direction-aware cue: going up the course reads "back", going
        // down reads "forward".
        const nextIndex = flatLessons.findIndex(
          (flatLesson) => flatLesson.id === lesson.id
        );
        const currentIndex =
          selectedLessonId === null
            ? -1
            : flatLessons.findIndex(
                (flatLesson) => flatLesson.id === selectedLessonId
              );
        playInteractionCue("select", {
          direction: currentIndex > nextIndex ? "back" : "forward",
          emphasis: "subtle",
        });
        goToLesson(lesson.id);
      }}
      type="button"
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          className={
            lesson.completed
              ? "bg-brand/15 text-brand flex size-4 shrink-0 items-center justify-center rounded-full"
              : "border-muted-foreground/50 flex size-4 shrink-0 items-center justify-center rounded-full border"
          }
        >
          {lesson.completed && <CheckIcon className="size-3" />}
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px] leading-5">
          {lesson.title}
        </span>
        {/* The check circle is decorative; screen readers get the status
          in words instead. */}
        {lessonScreenReaderStatus(lesson) === "" ? null : (
          <span className="sr-only">{lessonScreenReaderStatus(lesson)}</span>
        )}
      </span>
      <span className="text-muted-foreground pl-6 text-[11px] leading-4">
        {lessonKindLabel(lesson.kind)}
        {!lesson.hasContent && (
          <span aria-hidden="true">
            {lesson.generationFailed ? " · failed" : " · queued"}
          </span>
        )}
      </span>
    </button>
  );
}

function CourseSidebar({
  course,
  flatLessons,
  goToLesson,
  onCollapse,
  progressPercent,
  sections,
  selectedLessonId,
}: {
  course: {
    readonly completedLessonCount: number;
    readonly lessonCount: number;
    readonly title: string;
  };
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
          <h1 className="text-[16px] leading-snug font-semibold tracking-[-0.015em]">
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
        <nav className="space-y-6">
          {sections.map((section) => (
            <div key={section.id ?? section.title}>
              <p className="section-label pb-2">{section.title}</p>
              <ul className="space-y-0.5">
                {section.lessons.map((lesson) => (
                  <li key={lesson.id}>
                    <LessonListButton
                      flatLessons={flatLessons}
                      goToLesson={goToLesson}
                      lesson={lesson}
                      selectedLessonId={selectedLessonId}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
    </aside>
  );
}

interface LessonData {
  readonly completed: boolean;
  readonly content: LessonContent | null;
  readonly id: string;
  readonly kind: CourseLessonKind;
  readonly position: number;
  readonly title: string;
}

function LessonMainContent({
  courseId,
  coursePollStalled,
  emptyState,
  goToLesson,
  lessonData,
  lessonIsError,
  lessonIsPending,
  nextLesson,
  onRefreshCourse,
  onRetryLesson,
  selectedLessonId,
}: {
  courseId: string;
  coursePollStalled: boolean;
  emptyState?: LessonEmptyState | undefined;
  goToLesson: (lessonId: string | null) => void;
  lessonData: LessonData | undefined;
  lessonIsError: boolean;
  lessonIsPending: boolean;
  nextLesson: LessonLike | undefined;
  onRefreshCourse: () => void;
  onRetryLesson: () => void;
  selectedLessonId: string | null;
}) {
  if (lessonIsError) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
        <p className="text-sm font-medium">Could not load this lesson</p>
        <p className="text-muted-foreground text-xs">
          The lesson may still be generating. Try again in a moment.
        </p>
        <button
          className="border-border hover:bg-muted focus-visible:ring-ring rounded-md border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
          onClick={onRetryLesson}
          type="button"
        >
          Retry
        </button>
      </div>
    );
  }

  if (selectedLessonId === null) {
    if (coursePollStalled) {
      return (
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
          <p className="text-sm font-medium">No lessons have arrived yet</p>
          <p className="text-muted-foreground text-xs">
            Automatic checking has stopped. Refresh to look for newly generated
            lessons.
          </p>
          <Button onClick={onRefreshCourse} size="sm" variant="outline">
            Refresh now
          </Button>
        </div>
      );
    }
    return (
      <output className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
        <LoaderCircleIcon
          aria-hidden="true"
          className="text-muted-foreground size-5 animate-spin"
        />
        <p className="text-sm font-medium">Lessons are being prepared</p>
        <p className="text-muted-foreground text-xs">
          The Director is filling this course. It will appear here shortly.
        </p>
      </output>
    );
  }

  if (lessonIsPending || lessonData === undefined) {
    return (
      <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-10 lg:py-12">
        <LessonContentSkeleton />
      </div>
    );
  }

  if (
    lessonData.kind === "guided-explanation" &&
    lessonData.content !== null &&
    lessonData.content.kind === "guided-explanation"
  ) {
    return (
      <GuidedExplanationPlayer
        completed={lessonData.completed}
        content={lessonData.content}
        courseId={courseId}
        key={lessonData.id}
        lessonId={lessonData.id}
        nextLessonId={nextLesson?.id ?? null}
        nextLessonTitle={nextLesson?.title ?? null}
        onGoToLesson={goToLesson}
      />
    );
  }

  return (
    <div
      className="mx-auto w-full max-w-3xl flex-1 px-6 py-10 lg:py-12"
      key={lessonData.id}
    >
      <article>
        <header className="mb-8">
          <p className="section-label mb-2.5">
            {lessonKindLabel(lessonData.kind)} · Lesson {lessonData.position}
          </p>
          <h2 className="text-[30px] leading-[1.15] font-semibold tracking-[-0.03em] text-balance">
            {lessonData.title}
          </h2>
        </header>
        <LessonContentView emptyState={emptyState} lesson={lessonData} />
        <LessonCompletionControls
          completed={lessonData.completed}
          courseId={courseId}
          lessonId={lessonData.id}
          nextLessonId={nextLesson?.id ?? null}
          nextLessonTitle={nextLesson?.title ?? null}
          onGoToLesson={goToLesson}
        />
      </article>
    </div>
  );
}

function CourseQueryError({
  error,
  isRetrying,
  onRetry,
}: {
  error: unknown;
  isRetrying: boolean;
  onRetry: () => void;
}) {
  const courseIsMissing = isCourseNotFoundError(error);
  return (
    <MissingCourseNotice
      description={
        courseIsMissing
          ? "This course does not exist or is not available to your account."
          : "The course could not be loaded. Check your connection and try again."
      }
      isRetrying={isRetrying}
      onRetry={courseIsMissing ? undefined : onRetry}
      title={courseIsMissing ? "Course not found" : "Could not load the course"}
    />
  );
}

function CoursePageRoute() {
  const trpc = useTRPC();
  const { courseId } = Route.useParams();
  const { lesson: requestedLessonId } = Route.useSearch();
  const navigate = useNavigate();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  // Collapsed-rail outline popover: the 44px rail keeps lesson navigation
  // usable without expanding.
  const [isOutlinePopoverOpen, setIsOutlinePopoverOpen] = useState(false);
  // True once the course poll has given up waiting for content to land.
  const [coursePollStalled, setCoursePollStalled] = useState(false);
  const [openLessonQueue, setOpenLessonQueue] = useState<OpenLessonQueueState>({
    kind: "attempting",
  });
  // Poll bookkeeping: when this course started polling and when lesson
  // content last landed (the fingerprint changing resets the window).
  const pollClockRef = useRef<{
    courseId: string;
    fingerprint: string;
    lastProgressAt: number;
    startedAt: number;
  } | null>(null);
  const collapsedRailRef = useRef<HTMLDivElement | null>(null);
  const outlinePopoverRef = useRef<HTMLDialogElement | null>(null);
  const outlineTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileLessonsRef = useRef<HTMLDetailsElement | null>(null);
  const lessonScrollRef = useRef<HTMLElement | null>(null);

  const courseQuery = useQuery({
    ...trpc.courses.get.queryOptions({ courseId }),
    // The course fills live while the Director or the background lesson
    // generator writes content; poll only while any lesson is still empty,
    // back off after sustained polling, and stop outright once a long
    // stretch passes without any lesson landing.
    refetchInterval: (query) => {
      const detail = query.state.data;
      if (detail === undefined) {
        return false;
      }
      const needsContent = courseNeedsContentPolling(detail);
      if (!needsContent) {
        pollClockRef.current = null;
        setCoursePollStalled(false);
        return false;
      }
      const now = Date.now();
      const fingerprint = courseProgressFingerprint(detail.sections);
      let clock = pollClockRef.current;
      if (clock === null || clock.courseId !== courseId) {
        clock = {
          courseId,
          fingerprint,
          lastProgressAt: now,
          startedAt: now,
        };
        pollClockRef.current = clock;
      } else if (clock.fingerprint !== fingerprint) {
        // A lesson landed since the last look — the generation is alive.
        clock.fingerprint = fingerprint;
        clock.lastProgressAt = now;
      }
      const interval = coursePollInterval({
        hasUnfilledLesson: needsContent,
        msSinceLastProgress: now - clock.lastProgressAt,
        msSincePollStart: now - clock.startedAt,
      });
      // A stalled clock is only honest while it is actually stalled: any
      // later refetch that sees progress clears it again.
      setCoursePollStalled(interval === false);
      return interval;
    },
  });
  const sections = courseQuery.data?.sections ?? EMPTY_SECTIONS;

  const selectedLessonId = useMemo(() => {
    if (requestedLessonId !== undefined) {
      const requestedLesson = sections
        .flatMap((section) => section.lessons)
        .find((lesson) => lesson.id === requestedLessonId);
      if (requestedLesson !== undefined) {
        return requestedLesson.id;
      }
    }
    return pickInitialLesson(sections);
  }, [requestedLessonId, sections]);
  const previousLessonIdRef = useRef(selectedLessonId);
  useEffect(() => {
    if (previousLessonIdRef.current === selectedLessonId) {
      return;
    }
    previousLessonIdRef.current = selectedLessonId;
    const scrollOwner = lessonScrollRef.current;
    scrollOwner?.scrollTo({ behavior: "instant", top: 0 });
    scrollOwner?.focus({ preventScroll: true });
  }, [selectedLessonId]);

  const flatLessons = sections.flatMap((section) => section.lessons);
  const selectedLesson = flatLessons.find(
    (lesson) => lesson.id === selectedLessonId
  );

  const lessonQuery = useQuery({
    ...trpc.courses.getLesson.queryOptions({
      courseId,
      lessonId: selectedLessonId ?? "",
    }),
    enabled: selectedLessonId !== null,
    // A skeleton lesson is filled in the background; poll until content
    // lands — but once generation failed, or the course poll has given up
    // (nothing landed for a long stretch), stop here too. The failure state
    // offers a retry; the announce effect still patches content in the
    // moment a generation finishes.
    refetchInterval: (query) =>
      query.state.data?.content === null &&
      selectedLesson?.generationFailed !== true &&
      !coursePollStalled
        ? 2000
        : false,
  });

  const nextLesson =
    selectedLesson === undefined || selectedLessonId === null
      ? flatLessons.at(1)
      : flatLessons.at(flatLessons.indexOf(selectedLesson) + 1);

  function goToLesson(nextLessonId: string | null): void {
    if (nextLessonId === null) {
      void navigate({ to: "/courses" });
      return;
    }
    void navigate({
      params: { courseId },
      search: { lesson: nextLessonId },
      to: "/courses/$courseId",
    });
  }

  // Content fill: whenever the reader has a lesson open, the server starts a
  // detached generation fiber for the nearest unfilled lesson at or after it
  // and answers immediately. The course/lesson queries poll until the content
  // lands, so leaving the page never cancels the model work. The outcome also
  // drives the honest empty-content copy on screen.
  const queryClient = useQueryClient();
  const scheduleNextLesson = useMutation(
    trpc.courses.scheduleNextLessonModule.mutationOptions()
  );
  const openedLessonTriggerRef = useRef<string | null>(null);
  const scheduledLessonRef = useRef<{
    readonly lessonId: string;
    readonly title: string;
  } | null>(null);
  const scheduleRequestEpochRef = useRef(0);
  const openedLessonId = selectedLessonId;

  const queueNextLesson = useCallback(
    async (lessonId: string): Promise<void> => {
      const requestEpoch = scheduleRequestEpochRef.current + 1;
      scheduleRequestEpochRef.current = requestEpoch;
      setOpenLessonQueue({ kind: "attempting" });
      try {
        const outcome = await scheduleNextLesson.mutateAsync({
          courseId,
          lessonId,
        });
        if (requestEpoch !== scheduleRequestEpochRef.current) {
          return;
        }
        switch (outcome.kind) {
          case "scheduled": {
            setOpenLessonQueue({ kind: "generating" });
            scheduledLessonRef.current = {
              lessonId: outcome.lessonId,
              title: outcome.title,
            };
            // Clear the stale failure marker immediately so the empty view
            // switches back to "generating" instead of flashing the failure
            // card until the invalidated query refetches.
            queryClient.setQueryData(
              trpc.courses.get.queryKey({ courseId }),
              (current) =>
                current === undefined
                  ? current
                  : {
                      ...current,
                      sections: current.sections.map((section) => ({
                        ...section,
                        lessons: section.lessons.map((lesson) =>
                          lesson.id === outcome.lessonId &&
                          lesson.generationFailed
                            ? { ...lesson, generationFailed: false }
                            : lesson
                        ),
                      })),
                    }
            );
            void queryClient.invalidateQueries({
              queryKey: trpc.courses.get.queryKey({ courseId }),
            });
            void queryClient.invalidateQueries({
              queryKey: trpc.courses.getLesson.queryKey({
                courseId,
                lessonId: outcome.lessonId,
              }),
            });
            break;
          }
          case "already-generating": {
            // Another run holds the per-course generation slot; the announce
            // effect below queues this lesson once that run lands.
            setOpenLessonQueue({ kind: "generating" });
            break;
          }
          case "already-filled": {
            // Content landed between the lesson opening and the response —
            // the next poll renders it.
            setOpenLessonQueue({ kind: "generating" });
            break;
          }
          case "nothing-ahead": {
            // No generation is scheduled to fill this lesson.
            setOpenLessonQueue({ kind: "not-generating" });
            break;
          }
          default: {
            // The union is exhaustive; the case exists so the switch stays
            // safe against future kinds.
            break;
          }
        }
      } catch {
        if (requestEpoch !== scheduleRequestEpochRef.current) {
          return;
        }
        setOpenLessonQueue({ kind: "queue-failed" });
        toast.error("Couldn't queue the next lesson");
      }
    },
    [courseId, queryClient, scheduleNextLesson, trpc]
  );

  useEffect(() => {
    if (openedLessonId === null) {
      scheduleRequestEpochRef.current += 1;
      openedLessonTriggerRef.current = null;
      return;
    }
    const lessonTrigger = `${courseId}:${openedLessonId}`;
    if (openedLessonTriggerRef.current === lessonTrigger) {
      return;
    }
    openedLessonTriggerRef.current = lessonTrigger;
    void queueNextLesson(openedLessonId);
  }, [courseId, openedLessonId, queueNextLesson]);

  // Manual refresh from the stalled state: start the poll clock over and
  // pick the latest structure and lesson content up now.
  const refetchCourse = courseQuery.refetch;
  const refetchLesson = lessonQuery.refetch;
  const refreshCourse = useCallback(() => {
    pollClockRef.current = null;
    setCoursePollStalled(false);
    void refetchCourse();
    void refetchLesson();
  }, [refetchCourse, refetchLesson]);

  // Announce completion once the polled course structure sees the target
  // lesson gain content. A ref keeps this out of React state: the toast is
  // the only observable side effect.
  useEffect(() => {
    const scheduledLesson = scheduledLessonRef.current;
    if (scheduledLesson === null) {
      return;
    }
    const targetLesson = sections
      .flatMap((section) => section.lessons)
      .find((lesson) => lesson.id === scheduledLesson.lessonId);
    if (targetLesson?.hasContent === true) {
      scheduledLessonRef.current = null;
      toast.success(`Next lesson ready — ${scheduledLesson.title}`);
      void queryClient.invalidateQueries({
        queryKey: trpc.courses.getLesson.queryKey({
          courseId,
          lessonId: scheduledLesson.lessonId,
        }),
      });
      // The single-flight run just finished. If the reader is parked on
      // another unfilled lesson, queue it now — it could not start while
      // the previous run held the per-course generation slot. A lesson whose
      // own generation failed waits for the reader's retry instead.
      if (
        selectedLessonId !== null &&
        selectedLesson?.hasContent === false &&
        selectedLesson.generationFailed !== true
      ) {
        // oxlint-disable-next-line react/set-state-in-effect -- re-queueing the parked lesson the moment polled data lands is the point of this effect
        void queueNextLesson(selectedLessonId);
      }
    } else if (targetLesson?.generationFailed === true) {
      // The background run failed; its retry button owns the next attempt.
      scheduledLessonRef.current = null;
    }
  }, [
    courseId,
    queryClient,
    queueNextLesson,
    sections,
    selectedLesson,
    selectedLessonId,
    trpc,
  ]);

  // Collapsed-rail popover: focus the lesson list when it opens, and close
  // it on any click outside the rail column or Escape press.
  useEffect(() => {
    if (!isOutlinePopoverOpen) {
      return;
    }
    outlinePopoverRef.current?.focus();
    function onPointerDown(event: PointerEvent): void {
      const rail = collapsedRailRef.current;
      if (
        rail !== null &&
        event.target instanceof Node &&
        !rail.contains(event.target)
      ) {
        setIsOutlinePopoverOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        event.preventDefault();
        setIsOutlinePopoverOpen(false);
        outlineTriggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOutlinePopoverOpen]);

  if (courseQuery.isPending) {
    return <CoursePageSkeleton />;
  }

  if (courseQuery.isError) {
    const handleRetry = () => {
      void courseQuery.refetch();
    };
    return (
      <CourseQueryError
        error={courseQuery.error}
        isRetrying={courseQuery.isRefetching}
        onRetry={handleRetry}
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

  // What the open lesson's empty-content view should say: the reason comes
  // from a pure helper so its fallback ordering stays obvious, and the
  // matching action attaches here where the closure can capture the latest
  // handlers.
  const emptyReason = openLessonEmptyReason({
    contentIsNull: lessonQuery.data?.content === null,
    coursePollStalled,
    generationFailed: selectedLesson?.generationFailed === true,
    queueState: openLessonQueue,
  });
  let openLessonEmptyState: LessonEmptyState | undefined;
  if (emptyReason === null) {
    openLessonEmptyState = undefined;
  } else if (
    emptyReason === "queue-failed" ||
    emptyReason === "generation-failed"
  ) {
    openLessonEmptyState = {
      onRetryGeneration: () => {
        if (selectedLessonId !== null) {
          void queueNextLesson(selectedLessonId);
        }
      },
      reason: emptyReason,
    };
  } else if (emptyReason === "stalled") {
    openLessonEmptyState = { onRefresh: refreshCourse, reason: "stalled" };
  } else if (emptyReason === "legacy") {
    openLessonEmptyState = { reason: "legacy" };
  } else {
    openLessonEmptyState = { reason: "generating" };
  }

  // The popover's lesson buttons navigate and close the list in one go.
  function goToLessonFromPopover(nextLessonId: string | null): void {
    setIsOutlinePopoverOpen(false);
    goToLesson(nextLessonId);
  }

  // On mobile the outline is a <details> disclosure; picking a lesson should
  // collapse it so the lesson content is visible without an extra tap.
  function goToLessonFromMobile(nextLessonId: string | null): void {
    if (mobileLessonsRef.current !== null) {
      mobileLessonsRef.current.open = false;
    }
    goToLesson(nextLessonId);
  }

  return (
    <div className="bg-background text-foreground flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div
        className={`grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden transition-[grid-template-columns] duration-200 ease-out ${
          isSidebarCollapsed
            ? "md:grid-cols-[44px_minmax(0,1fr)]"
            : "md:grid-cols-[280px_minmax(0,1fr)]"
        }`}
      >
        {/* Sidebar: course, headings (sections), subheadings (lessons) */}
        {isSidebarCollapsed ? (
          <div
            className="border-border/70 bg-sidebar relative hidden min-h-0 flex-col items-center border-r pt-4 md:flex"
            ref={collapsedRailRef}
          >
            <Button
              aria-controls="course-outline-popover"
              aria-expanded={isOutlinePopoverOpen}
              aria-label="Browse course lessons"
              onClick={() => {
                playInteractionCue("toggle", { emphasis: "subtle" });
                setIsOutlinePopoverOpen((currentlyOpen) => !currentlyOpen);
              }}
              ref={outlineTriggerRef}
              size="icon-sm"
              title="Browse course lessons"
              variant="ghost"
            >
              <ListIcon aria-hidden="true" className="size-4" />
            </Button>
            <Button
              aria-expanded={false}
              aria-label="Expand course outline"
              onClick={() => {
                playInteractionCue("toggle", { emphasis: "subtle" });
                setIsOutlinePopoverOpen(false);
                setIsSidebarCollapsed(false);
              }}
              size="icon-sm"
              title="Expand course outline"
              variant="ghost"
            >
              <PanelLeftOpenIcon aria-hidden="true" className="size-4" />
            </Button>
            {isOutlinePopoverOpen ? (
              <dialog
                aria-label="Course lessons"
                className="bg-sidebar border-border/70 absolute top-0 left-full z-40 ml-2 max-h-[min(70vh,560px)] w-80 overflow-y-auto overscroll-none rounded-xl border p-3 shadow-xl shadow-black/10"
                id="course-outline-popover"
                open
                ref={outlinePopoverRef}
                tabIndex={-1}
              >
                <p className="px-2 pb-0.5 text-[13px] leading-snug font-semibold">
                  {course.title}
                </p>
                <p className="text-muted-foreground px-2 pb-2 text-xs">
                  {`${course.completedLessonCount} of ${course.lessonCount} lessons · ${progressPercent}%`}
                </p>
                <nav className="space-y-4">
                  {sections.map((section) => (
                    <div key={section.id ?? section.title}>
                      <p className="section-label pb-1.5">{section.title}</p>
                      <ul className="space-y-0.5">
                        {section.lessons.map((lesson) => (
                          <li key={lesson.id}>
                            <LessonListButton
                              flatLessons={flatLessons}
                              goToLesson={goToLessonFromPopover}
                              lesson={lesson}
                              selectedLessonId={selectedLessonId}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </nav>
              </dialog>
            ) : null}
          </div>
        ) : (
          <div className="hidden min-h-0 md:block">
            <CourseSidebar
              course={course}
              flatLessons={flatLessons}
              goToLesson={goToLesson}
              onCollapse={() => {
                playInteractionCue("toggle", { emphasis: "subtle" });
                setIsSidebarCollapsed(true);
              }}
              progressPercent={progressPercent}
              sections={sections}
              selectedLessonId={selectedLessonId}
            />
          </div>
        )}

        {/* Center: lesson content — scrolls internally, never the page. This
          is a section, not a nested <main>: the root layout owns the page's
          single main landmark. */}
        <section
          aria-label={
            selectedLesson === undefined
              ? "Lessons"
              : `Lesson: ${selectedLesson.title}`
          }
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-none scroll-smooth outline-none"
          ref={lessonScrollRef}
          tabIndex={-1}
        >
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
            <nav className="mt-3 space-y-4">
              {sections.map((section) => (
                <div key={section.id ?? section.title}>
                  <p className="section-label pb-1.5">{section.title}</p>
                  <ul className="space-y-0.5">
                    {section.lessons.map((lesson) => (
                      <li key={lesson.id}>
                        <LessonListButton
                          flatLessons={flatLessons}
                          goToLesson={goToLessonFromMobile}
                          lesson={lesson}
                          selectedLessonId={selectedLessonId}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          </details>
          <LessonMainContent
            courseId={courseId}
            coursePollStalled={coursePollStalled}
            emptyState={openLessonEmptyState}
            goToLesson={goToLesson}
            lessonData={lessonQuery.data}
            lessonIsError={lessonQuery.isError}
            lessonIsPending={lessonQuery.isPending}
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
