import { Button } from "@curio/ui/components/button";
import { ListIcon, PanelLeftOpenIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { playInteractionCue } from "@/utils/sound";

import type {
  CourseSidebarSection,
  CourseSummary,
  LessonLike,
} from "./course-lesson-model";
import { CourseOutlineSections } from "./course-outline-sections";

export function CollapsedCourseRail({
  course,
  flatLessons,
  goToLesson,
  onExpand,
  progressPercent,
  sections,
  selectedLessonId,
}: {
  course: CourseSummary;
  flatLessons: readonly LessonLike[];
  goToLesson: (lessonId: string | null) => void;
  onExpand: () => void;
  progressPercent: number;
  sections: readonly CourseSidebarSection[];
  selectedLessonId: string | null;
}) {
  const [isOutlinePopoverOpen, setIsOutlinePopoverOpen] = useState(false);
  const collapsedRailRef = useRef<HTMLDivElement | null>(null);
  const expandButtonRef = useRef<HTMLButtonElement | null>(null);
  const outlinePopoverRef = useRef<HTMLDialogElement | null>(null);
  const outlineTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    expandButtonRef.current?.focus();
  }, []);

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

  function goToLessonFromPopover(nextLessonId: string | null) {
    setIsOutlinePopoverOpen(false);
    outlineTriggerRef.current?.focus();
    goToLesson(nextLessonId);
  }

  return (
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
          onExpand();
        }}
        ref={expandButtonRef}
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
          <p className="px-2 pb-0.5 text-lg leading-snug font-semibold tracking-tight wrap-anywhere">
            {course.title}
          </p>
          <p className="text-muted-foreground px-2 pb-2 text-xs">
            {`${course.completedLessonCount} of ${course.lessonCount} lessons · ${progressPercent}%`}
          </p>
          <CourseOutlineSections
            className="space-y-4"
            flatLessons={flatLessons}
            goToLesson={goToLessonFromPopover}
            sections={sections}
            selectedLessonId={selectedLessonId}
          />
        </dialog>
      ) : null}
    </div>
  );
}
