import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@curio/ui/components/alert-dialog";
import { Button } from "@curio/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { LoaderIcon, Share2Icon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ProgressFromZero } from "@/components/animated-progress";
import { SectionHeader } from "@/components/page-layout";
import { playInteractionCue } from "@/utils/sound";
import { useTRPC } from "@/utils/trpc";

import { CourseCardArt } from "./course-card-art";
import { progressPercent } from "./section-shared";
import type { CourseSummaryView } from "./section-shared";

const cardActionButtonClass =
  "bg-card text-muted-foreground hover:text-foreground hover:border-foreground/20 hover:bg-secondary focus-visible:ring-ring inline-flex items-center justify-center rounded-lg border p-2 transition duration-150 focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50";

/** Share + delete icon buttons, pinned to the card's bottom-right corner.
 * Sits outside the card link so the nested-element rules stay clean. */
export function CardActions({
  courseId,
  title,
}: {
  courseId: string;
  title: string;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [isSharing, setIsSharing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const deleteCourse = useMutation(trpc.courses.delete.mutationOptions());

  async function shareCourse() {
    const shareUrl = `${window.location.origin}/courses/${courseId}`;

    if (navigator.share !== undefined) {
      setIsSharing(true);

      try {
        await navigator.share({ title, url: shareUrl });
        setIsSharing(false);

        return;
      } catch (shareError: unknown) {
        setIsSharing(false);

        if (shareError instanceof Error && shareError.name === "AbortError") {
          return;
        }
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      playInteractionCue("success", { emphasis: "subtle" });
      toast.success("Course link copied");
    } catch {
      toast.error("Could not copy the course link");
    }
  }

  function confirmDelete() {
    deleteCourse.mutate(
      { courseId },
      {
        onError: (mutationError) => {
          toast.error(mutationError.message);
        },
        onSuccess: () => {
          setConfirmOpen(false);
          void queryClient.invalidateQueries({
            queryKey: trpc.courses.pathKey(),
          });
          toast.success(`Course "${title}" deleted`);
          playInteractionCue("close", { emphasis: "strong" });
        },
      }
    );
  }

  const deleteButtonClass = deleteCourse.isPending
    ? `${cardActionButtonClass} text-destructive`
    : `${cardActionButtonClass} hover:border-destructive/40 hover:text-destructive`;

  return (
    <AlertDialog
      onOpenChange={(open) => {
        if (!deleteCourse.isPending) {
          if (!open) {
            deleteCourse.reset();
          }

          setConfirmOpen(open);
        }
      }}
      open={confirmOpen}
    >
      <div className="absolute top-1/2 right-2 z-10 flex -translate-y-1/2 items-center gap-1 transition-opacity duration-150 md:pointer-fine:opacity-0 md:pointer-fine:group-focus-within:opacity-100 md:pointer-fine:group-hover:opacity-100">
        <button
          aria-busy={isSharing}
          aria-label={`Share ${title}`}
          className={cardActionButtonClass}
          disabled={isSharing || deleteCourse.isPending}
          onClick={() => {
            playInteractionCue("tap", { emphasis: "subtle" });
            void shareCourse();
          }}
          type="button"
        >
          {isSharing ? (
            <LoaderIcon className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Share2Icon className="size-4" aria-hidden="true" />
          )}
        </button>
        <button
          aria-busy={deleteCourse.isPending}
          aria-label={`Delete ${title}`}
          className={deleteButtonClass}
          disabled={deleteCourse.isPending}
          onClick={() => {
            setConfirmOpen(true);
          }}
          type="button"
        >
          {deleteCourse.isPending ? (
            <LoaderIcon className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Trash2Icon className="size-4" aria-hidden="true" />
          )}
        </button>
      </div>

      <AlertDialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            {`Delete "${title}"?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            The course and its lessons — including progress — are removed
            permanently. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {deleteCourse.isError && !deleteCourse.isPending ? (
          <p className="text-destructive text-xs break-words" role="alert">
            {`Could not delete this course: ${deleteCourse.error.message}`}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={deleteCourse.isPending}
            onClick={() => {
              setConfirmOpen(false);
            }}
          >
            Cancel
          </AlertDialogCancel>
          <Button
            aria-busy={deleteCourse.isPending}
            disabled={deleteCourse.isPending}
            onClick={() => {
              confirmDelete();
            }}
            variant="destructive"
          >
            {deleteCourse.isPending ? "Deleting…" : "Delete course"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function CourseCard({
  active,
  course,
}: {
  active: boolean;
  course: CourseSummaryView;
}) {
  const percent = progressPercent(course);

  return (
    <div
      className="group hover:bg-card/50 border-border relative w-full border-b transition-colors duration-200"
      key={course.id}
    >
      <Link
        className="focus-visible:ring-ring flex items-center gap-4 px-2 py-3 pr-20 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
        data-cue="navigate"
        params={{ courseId: course.id }}
        to="/courses/$courseId"
      >
        <div className="border-border relative hidden h-[82px] w-[136px] shrink-0 overflow-hidden rounded-xl border sm:block">
          <CourseCardArt active={active} />
        </div>
        <div className="min-w-0 flex-1">
          <span className="block truncate text-base leading-tight font-medium tracking-tight">
            {course.title}
          </span>
          <p className="text-muted-foreground mt-1.5 text-xs">
            {active
              ? "In progress"
              : `${course.completedLessonCount} of ${course.lessonCount} lessons`}
          </p>
        </div>
        <div className="hidden w-[200px] shrink-0 items-center gap-3 md:flex">
          <ProgressFromZero
            className="h-1 flex-1"
            label={`${course.title} progress`}
            percent={percent}
          />
          <span className="text-muted-foreground font-mono text-xs tabular-nums">
            {`${course.completedLessonCount}/${course.lessonCount}`}
          </span>
        </div>
      </Link>
      <CardActions courseId={course.id} title={course.title} />
    </div>
  );
}

export function CourseListSection({
  activeCourseId,
  courses,
  empty,
}: {
  activeCourseId: string | null;
  courses: readonly CourseSummaryView[];
  empty: React.ReactNode;
}) {
  return (
    <section>
      <SectionHeader>Your courses</SectionHeader>
      {courses.length > 0 ? (
        <div className="border-border border-t">
          {courses.map((course) => (
            <CourseCard
              active={course.id === activeCourseId}
              course={course}
              key={course.id}
            />
          ))}
        </div>
      ) : (
        empty
      )}
    </section>
  );
}
