import { CheckIcon } from "lucide-react";

import { playInteractionCue } from "@/utils/sound";

import {
  lessonKindLabel,
  lessonScreenReaderStatus,
} from "./course-lesson-model";
import type { CourseSidebarSection, LessonLike } from "./course-lesson-model";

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
          ? "bg-accent text-foreground focus-visible:ring-ring border-brand/30 flex w-full flex-col gap-1 rounded-md border px-2 py-1.5 text-left transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none"
          : "hover:bg-accent text-muted-foreground hover:text-foreground focus-visible:ring-ring flex w-full flex-col gap-1 rounded-md border border-transparent px-2 py-1.5 text-left transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none"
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
        <span className="min-w-0 flex-1 text-sm leading-5 font-medium wrap-anywhere">
          {lesson.title}
        </span>
        {lessonScreenReaderStatus(lesson) === "" ? null : (
          <span className="sr-only">{lessonScreenReaderStatus(lesson)}</span>
        )}
      </span>
      <span className="text-muted-foreground pl-6 text-xs leading-4">
        {lessonKindLabel(lesson.kind)}
        {!lesson.hasContent && (
          <span
            aria-hidden="true"
            className={lesson.generationFailed ? "text-destructive" : undefined}
          >
            {lesson.generationFailed ? " · failed" : " · queued"}
          </span>
        )}
      </span>
    </button>
  );
}

export function CourseOutlineSections({
  className,
  flatLessons,
  goToLesson,
  sections,
  selectedLessonId,
}: {
  className: string;
  flatLessons: readonly LessonLike[];
  goToLesson: (lessonId: string | null) => void;
  sections: readonly CourseSidebarSection[];
  selectedLessonId: string | null;
}) {
  if (flatLessons.length === 0) {
    return (
      <nav className={className}>
        <p className="text-muted-foreground text-sm leading-5">
          Lessons will appear here once the Director writes them.
        </p>
      </nav>
    );
  }

  return (
    <nav className={className}>
      {sections.map((section, sectionIndex) => (
        <div key={section.id ?? `${sectionIndex}:${section.title}`}>
          <p className="pb-2 text-base leading-snug font-medium tracking-tight wrap-anywhere">
            {section.title}
          </p>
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
  );
}
