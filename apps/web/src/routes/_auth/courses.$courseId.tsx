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
import type { CourseQueryFailure } from "./-course-page";

const courseSearchSchema = z.object({
  lesson: z.preprocess((value) => {
    const parsed = z.string().safeParse(value);

    return parsed.success && parsed.data.length > 0
      ? parsed.data
      : undefined;
  }, z.string().min(1).optional()),
});

export const Route = createFileRoute("/_auth/courses/$courseId")({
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

function lessonKindLabel(kind: CourseLessonKind) {
  return LESSON_KIND_LABELS[kind];
}

function pickInitialLesson(
  sections: readonly { lessons: readonly LessonLike[] }[]
) {
  const allLessons = sections.flatMap((section) => section.lessons);
  const firstIncomplete = allLessons.find((lesson) => !lesson.completed);

  return firstIncomplete?.id ?? allLessons.at(-1)?.id ?? null;
}

function lessonScreenReaderStatus(lesson: LessonLike) {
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
        <span className="min-w-0 flex-1 truncate text-sm leading-5">
          {lesson.title}
        </span>
        {lessonScreenReaderStatus(lesson) === "" ? null : (
          <span className="sr-only">{lessonScreenReaderStatus(lesson)}</span>
        )}
      </span>
      <span className="text-muted-foreground pl-6 text-xs leading-4">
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
          <h2 className="text-3xl leading-tight font-semibold text-balance">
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
  error: CourseQueryFailure | null;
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

// oxlint-disable-next-line react-doctor/no-giant-component -- CoursePageRoute owns course polling, lesson routing, outline and popover state in one route surface
function CoursePageRoute() {
  const trpc = useTRPC();
  const { courseId } = Route.useParams();
  const { lesson: requestedLessonId } = Route.useSearch();
  const navigate = useNavigate();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isOutlinePopoverOpen, setIsOutlinePopoverOpen] = useState(false);
  const [coursePollStalled, setCoursePollStalled] = useState(false);

  const [openLessonQueue, setOpenLessonQueue] = useState<OpenLessonQueueState>({
    kind: "attempting",
  });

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
        clock.fingerprint = fingerprint;
        clock.lastProgressAt = now;
      }

      const interval = coursePollInterval({
        hasUnfilledLesson: needsContent,
        msSinceLastProgress: now - clock.lastProgressAt,
        msSincePollStart: now - clock.startedAt,
      });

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

  const goToLesson = useCallback(
    (nextLessonId: string | null) => {
      if (nextLessonId === null) {
        void navigate({ to: "/courses" });

        return;
      }

      void navigate({
        params: { courseId },
        search: { lesson: nextLessonId },
        to: "/courses/$courseId",
      });
    },
    [courseId, navigate]
  );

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
    async (lessonId: string) => {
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
            setOpenLessonQueue({ kind: "generating" });
            break;
          }

          case "already-filled": {
            setOpenLessonQueue({ kind: "generating" });
            break;
          }

          case "nothing-ahead": {
            setOpenLessonQueue({ kind: "not-generating" });
            break;
          }

          default: {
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

  const refetchCourse = courseQuery.refetch;
  const refetchLesson = lessonQuery.refetch;

  const refreshCourse = useCallback(() => {
    pollClockRef.current = null;
    setCoursePollStalled(false);
    void refetchCourse();
    void refetchLesson();
  }, [refetchCourse, refetchLesson]);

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

      if (
        selectedLessonId !== null &&
        selectedLesson?.hasContent === false &&
        !selectedLesson.generationFailed
      ) {
        // oxlint-disable-next-line react/set-state-in-effect -- re-queueing the parked lesson the moment polled data lands is the point of this effect
        void queueNextLesson(selectedLessonId);
      }
    } else if (targetLesson?.generationFailed === true) {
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

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const rail = collapsedRailRef.current;

      if (
        rail !== null &&
        event.target instanceof Node &&
        !rail.contains(event.target)
      ) {
        setIsOutlinePopoverOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setIsOutlinePopoverOpen(false);
        outlineTriggerRef.current?.focus();
      }
    }

    if (isOutlinePopoverOpen) {
      outlinePopoverRef.current?.focus();
      document.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("keydown", onKeyDown);
    }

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

  function goToLessonFromPopover(nextLessonId: string | null) {
    setIsOutlinePopoverOpen(false);
    goToLesson(nextLessonId);
  }

  function goToLessonFromMobile(nextLessonId: string | null) {
    if (mobileLessonsRef.current !== null) {
      mobileLessonsRef.current.open = false;
    }

    goToLesson(nextLessonId);
  }

  return (
    <div className="bg-background text-foreground flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div
        className={`course-grid-transition grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden ${
          isSidebarCollapsed
            ? "md:grid-cols-[44px_minmax(0,1fr)]"
            : "md:grid-cols-[280px_minmax(0,1fr)]"
        }`}
      >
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
                <p className="px-2 pb-0.5 text-sm leading-snug font-semibold">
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
