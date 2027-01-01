import {
  CREATE_COURSE_TOOL_NAME,
  CREATE_LESSON_TOOL_NAME,
} from "@curio/api/domain/tool-contracts";
import { Skeleton } from "@curio/ui/components/skeleton";
import { Link } from "@tanstack/react-router";
import type { ToolUIPart } from "ai";
import { Option } from "effect";
import {
  ArrowUpRightIcon,
  BookOpenCheckIcon,
  CheckIcon,
  LoaderCircleIcon,
  XIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { toolFailureMessage } from "@/utils/chat-error-state";
import {
  toCourseOutlineInput,
  toCourseScaffoldData,
  toLessonChunkData,
  toLessonToolInput,
} from "@/utils/chat-schemas";
import type {
  CourseOutlineInputView,
  CourseScaffoldView,
} from "@/utils/chat-schemas";

const COURSE_TOOL_TYPE = `tool-${CREATE_COURSE_TOOL_NAME}`;
const LESSON_TOOL_TYPE = `tool-${CREATE_LESSON_TOOL_NAME}`;

type LessonStatus = "active" | "done" | "failed" | "pending";

const LESSON_STATUS_LABELS: Record<LessonStatus, string> = {
  active: "In progress",
  done: "Done",
  failed: "Failed",
  pending: "Pending",
};

interface CourseLessonRow {
  readonly errorMessage: string | undefined;
  readonly key: string;
  readonly status: LessonStatus;
  readonly title: string;
}

interface CourseSectionRow {
  readonly lessons: readonly CourseLessonRow[];
  readonly title: string;
}

interface LessonPartStates {
  readonly activeIds: ReadonlySet<string>;
  readonly completedIds: ReadonlySet<string>;
  readonly failedById: ReadonlyMap<string, string>;
}

function lessonPartId(part: ToolUIPart) {
  if (part.state === "output-available") {
    const output = toLessonChunkData(part.output);

    if (Option.isSome(output) && Option.isSome(output.value.lessonId)) {
      return output.value.lessonId.value;
    }
  }

  const input = toLessonToolInput(part.input);

  return Option.isSome(input) ? input.value.lessonId : null;
}

function collectLessonStates(parts: readonly ToolUIPart[]) {
  const activeIds = new Set<string>();
  const completedIds = new Set<string>();
  const failedById = new Map<string, string>();

  for (const part of parts) {
    const lessonId = lessonPartId(part);

    if (lessonId === null) {
      continue;
    }

    if (part.state === "output-error" || part.state === "output-denied") {
      activeIds.delete(lessonId);
      completedIds.delete(lessonId);
      failedById.set(
        lessonId,
        toolFailureMessage(part, {
          denied: "This lesson was not approved.",
          error: "This lesson couldn’t be filled.",
        })
      );
      continue;
    }

    if (part.state === "output-available") {
      activeIds.delete(lessonId);
      failedById.delete(lessonId);
      completedIds.add(lessonId);
      continue;
    }

    completedIds.delete(lessonId);
    failedById.delete(lessonId);
    activeIds.add(lessonId);
  }

  return { activeIds, completedIds, failedById };
}

function lessonRow({ errorMessage, key, status, title }: CourseLessonRow) {
  return { errorMessage, key, status, title };
}

function statusForLesson(lessonId: string, states: LessonPartStates) {
  if (states.completedIds.has(lessonId)) {
    return { errorMessage: undefined, status: "done" as const };
  }

  const errorMessage = states.failedById.get(lessonId);

  if (errorMessage !== undefined) {
    return { errorMessage, status: "failed" as const };
  }

  if (states.activeIds.has(lessonId)) {
    return { errorMessage: undefined, status: "active" as const };
  }

  return { errorMessage: undefined, status: "pending" as const };
}

function sectionsFromScaffold(
  scaffold: CourseScaffoldView,
  states: LessonPartStates
) {
  const sections: { lessons: CourseLessonRow[]; title: string }[] = [];

  for (const lesson of scaffold.lessons) {
    const sectionTitle =
      lesson.sectionTitle.trim() === "" ? "Lessons" : lesson.sectionTitle;

    let section = sections.at(-1);

    if (section === undefined || section.title !== sectionTitle) {
      section = { lessons: [], title: sectionTitle };
      sections.push(section);
    }

    section.lessons.push(
      lessonRow({
        ...statusForLesson(lesson.id, states),
        key: lesson.id,
        title: lesson.title,
      })
    );
  }

  return sections;
}

function sectionsFromOutline(outline: CourseOutlineInputView) {
  return outline.sections.map((section, sectionIndex) => ({
    lessons: section.lessons.map((lesson, lessonIndex) =>
      lessonRow({
        errorMessage: undefined,
        key: `${sectionIndex}-${lessonIndex}`,
        status: "pending" as const,
        title: lesson.title,
      })
    ),
    title: section.title,
  }));
}

function sectionsFromLessonParts(
  parts: readonly ToolUIPart[],
  states: LessonPartStates
) {
  return [
    {
      lessons: parts.map((part, index) => {
        const lessonId = lessonPartId(part) ?? `lesson-${index}`;

        const chunk =
          part.state === "output-available"
            ? toLessonChunkData(part.output)
            : Option.none<{ readonly title: string }>();

        const title =
          Option.isSome(chunk) && chunk.value.title.trim() !== ""
            ? chunk.value.title
            : "Lesson";

        return lessonRow({
          ...statusForLesson(lessonId, states),
          key: `${lessonId}-${index}`,
          title,
        });
      }),
      title: "Lessons",
    },
  ];
}

function courseMeta({
  completedCount,
  courseError,
  failedCount,
  hasLessonParts,
  hasScaffold,
  hasOutline,
  totalCount,
}: {
  readonly completedCount: number;
  readonly courseError: string | null;
  readonly failedCount: number;
  readonly hasLessonParts: boolean;
  readonly hasScaffold: boolean;
  readonly hasOutline: boolean;
  readonly totalCount: number;
}) {
  if (courseError !== null) {
    return "Course could not be created";
  }

  const remainingCount = totalCount - completedCount - failedCount;

  if (totalCount > 0 && remainingCount === 0) {
    return failedCount === 0
      ? `Course ready · ${completedCount}/${totalCount} lessons`
      : `Course ready · ${completedCount}/${totalCount} lessons · ${failedCount} failed`;
  }

  if (hasScaffold || hasLessonParts) {
    return `Building course · ${completedCount}/${totalCount} lessons`;
  }

  if (hasOutline) {
    return totalCount > 0
      ? `Planning course · ${totalCount} lessons`
      : "Planning course";
  }

  return "Drafting an outline";
}

function buildCourseViewModel(parts: readonly ToolUIPart[]) {
  const coursePart = parts.find((part) => part.type === COURSE_TOOL_TYPE);
  const lessonParts = parts.filter((part) => part.type === LESSON_TOOL_TYPE);
  const states = collectLessonStates(lessonParts);

  const outline = Option.getOrElse(
    coursePart === undefined
      ? Option.none<CourseOutlineInputView>()
      : toCourseOutlineInput(coursePart.input),
    () => null
  );

  const scaffold =
    coursePart?.state === "output-available"
      ? toCourseScaffoldData(coursePart.output)
      : Option.none<CourseScaffoldView>();

  let sections: readonly CourseSectionRow[];
  let title: string;
  let courseId = Option.none<string>();
  let courseError: string | null = null;
  let isPlanning = false;

  if (Option.isSome(scaffold)) {
    const { courseId: scaffoldCourseId, title: scaffoldTitle } = scaffold.value;
    sections = sectionsFromScaffold(scaffold.value, states);
    title = scaffoldTitle;
    courseId = scaffoldCourseId;
  } else if (
    coursePart !== undefined &&
    (coursePart.state === "output-error" ||
      coursePart.state === "output-denied")
  ) {
    sections = outline === null ? [] : sectionsFromOutline(outline);
    title = outline?.title ?? "Course creation";
    courseError = toolFailureMessage(coursePart, {
      denied: "Course creation was not approved.",
      error: "The Director couldn’t create this course.",
    });
  } else if (outline !== null) {
    const { title: outlineTitle } = outline;
    sections = sectionsFromOutline(outline);
    title = outlineTitle;
  } else if (lessonParts.length > 0) {
    sections = sectionsFromLessonParts(lessonParts, states);
    title = "Course lessons";
  } else {
    sections = [];
    title = "Planning your course";
    isPlanning = true;
  }

  const lessons = sections.flatMap((section) => section.lessons);

  const completedCount = lessons.filter(
    (lesson) => lesson.status === "done"
  ).length;

  const failedCount = lessons.filter(
    (lesson) => lesson.status === "failed"
  ).length;

  const totalCount = lessons.length;
  const hasScaffold = Option.isSome(scaffold);
  const hasLessonParts = lessonParts.length > 0;

  const meta = courseMeta({
    completedCount,
    courseError,
    failedCount,
    hasLessonParts,
    hasScaffold,
    hasOutline: outline !== null,
    totalCount,
  });

  return {
    completedCount,
    courseError,
    courseId,
    isPlanning,
    meta,
    sections,
    title,
    totalCount,
  };
}

function LessonStatusMark({ status }: { readonly status: LessonStatus }) {
  let mark: ReactNode = null;

  if (status === "done") {
    mark = (
      <span
        aria-hidden="true"
        className="bg-brand/15 text-brand flex size-5 shrink-0 items-center justify-center rounded-full"
      >
        <CheckIcon aria-hidden="true" className="size-3" />
      </span>
    );
  } else if (status === "failed") {
    mark = (
      <span
        aria-hidden="true"
        className="bg-destructive/15 text-destructive flex size-5 shrink-0 items-center justify-center rounded-full"
      >
        <XIcon aria-hidden="true" className="size-3" />
      </span>
    );
  } else if (status === "active") {
    mark = (
      <span
        aria-hidden="true"
        className="text-primary flex size-5 shrink-0 items-center justify-center"
      >
        <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
      </span>
    );
  } else {
    mark = (
      <span
        aria-hidden="true"
        className="border-border flex size-5 shrink-0 items-center justify-center rounded-full border"
      >
        <span className="bg-muted-foreground/40 size-1.5 rounded-full" />
      </span>
    );
  }

  return (
    <>
      <span className="sr-only">{LESSON_STATUS_LABELS[status]}</span>
      {mark}
    </>
  );
}

function lessonTitleClass(status: LessonStatus) {
  if (status === "failed") {
    return "text-destructive";
  }

  if (status === "pending") {
    return "text-muted-foreground";
  }

  return "text-foreground";
}

export function CourseCreationCard({
  parts,
}: {
  readonly parts: readonly ToolUIPart[];
}) {
  const course = buildCourseViewModel(parts);

  return (
    <div className="surface-card w-full overflow-hidden">
      <header className="flex items-start gap-3 p-4 sm:p-5">
        <BookOpenCheckIcon
          aria-hidden="true"
          className="text-primary mt-0.5 size-5 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <h3 className="text-lg leading-snug font-medium tracking-tight text-balance wrap-anywhere">
            {course.title}
          </h3>
          <p className="text-muted-foreground mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
            <span>{course.meta}</span>
            {Option.isSome(course.courseId) ? (
              <>
                <span aria-hidden="true">·</span>
                <Link
                  className="text-primary focus-visible:ring-ring inline-flex shrink-0 items-center gap-1 rounded-sm text-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
                  params={{ courseId: course.courseId.value }}
                  to="/courses/$courseId"
                >
                  Open course
                  <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
                </Link>
              </>
            ) : null}
          </p>
          {course.courseError === null ? null : (
            <p
              className="text-destructive mt-2 text-sm leading-5 wrap-anywhere"
              role="alert"
            >
              {course.courseError}
            </p>
          )}
        </div>
      </header>

      {course.sections.length > 0 ? (
        <section
          aria-label={`${course.title} lessons`}
          className="border-border divide-border divide-y border-t"
        >
          {course.sections.map((section, sectionIndex) => (
            <section
              className="px-4 py-3.5 sm:px-5"
              key={`${section.title}-${sectionIndex}`}
            >
              <h4 className="text-foreground text-base leading-snug font-medium wrap-anywhere">
                {section.title}
              </h4>
              <ul className="mt-2.5 space-y-2">
                {section.lessons.map((lesson) => (
                  <li
                    className="flex items-start gap-2.5 text-sm leading-5"
                    key={lesson.key}
                  >
                    <LessonStatusMark status={lesson.status} />
                    <div className="min-w-0 flex-1">
                      <span
                        className={`block font-medium wrap-anywhere ${lessonTitleClass(lesson.status)}`}
                      >
                        {lesson.title}
                      </span>
                      {lesson.errorMessage === undefined ? null : (
                        <span className="text-destructive mt-0.5 block text-xs leading-4 wrap-anywhere">
                          {lesson.errorMessage}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </section>
      ) : null}

      {course.isPlanning ? (
        <div className="border-border space-y-2.5 border-t px-4 py-4 sm:px-5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      ) : null}
    </div>
  );
}

export function ChatSkeleton() {
  return (
    <div aria-busy="true" className="flex size-full min-h-0 min-w-0">
      <output className="sr-only">Loading conversation…</output>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="mx-auto w-full max-w-3xl flex-1 space-y-6 overflow-hidden px-5 pt-24 pb-8 md:pt-16">
          <div className="flex justify-start">
            <Skeleton className="h-14 w-2/3" rounding="xl" />
          </div>
          <div className="flex justify-end">
            <Skeleton className="h-10 w-1/2" rounding="xl" />
          </div>
          <div className="flex justify-start">
            <Skeleton className="h-24 w-3/4" rounding="xl" />
          </div>
          <div className="flex justify-end">
            <Skeleton className="h-8 w-1/3" rounding="xl" />
          </div>
        </div>
        <div className="mx-auto w-full max-w-3xl px-5 pb-5">
          <Skeleton className="h-28 w-full" rounding="xl" />
        </div>
      </div>

      <aside className="bg-sidebar hidden h-full w-64 shrink-0 flex-col border-l lg:flex">
        <div className="px-3 pt-3 pb-2">
          <Skeleton className="h-3 w-24" />
        </div>
        <div className="flex items-center justify-center gap-1 px-2 pb-2">
          {[0, 1, 2, 3, 4, 5].map((filterChip) => (
            <Skeleton className="size-7" key={`filter-${filterChip}`} />
          ))}
        </div>
        <div className="flex-1 space-y-4 overflow-hidden px-3">
          <div className="space-y-2">
            <Skeleton className="h-2.5 w-16" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-2.5 w-20" />
            <Skeleton className="h-8 w-full" />
          </div>
        </div>
      </aside>
    </div>
  );
}
