import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef } from "react";

import { useTRPC } from "@/utils/trpc";

import { useCourseDetailQuery } from "./course-detail-query";
import { EMPTY_SECTIONS, pickInitialLesson } from "./course-lesson-model";
import { resolveOpenLessonEmptyState } from "./open-lesson-empty-state";
import { useNextLessonQueue } from "./use-next-lesson-queue";

export function useCoursePageController({
  courseId,
  requestedLessonId,
}: {
  courseId: string;
  requestedLessonId: string | undefined;
}) {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const lessonScrollRef = useRef<HTMLElement | null>(null);

  const { coursePollStalled, courseQuery, resetCoursePolling } =
    useCourseDetailQuery(courseId);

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
    selectedLesson === undefined
      ? undefined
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

  const { openLessonQueue, queueNextLesson } = useNextLessonQueue({
    courseId,
    sections,
    selectedLesson,
    selectedLessonId,
  });

  const refetchCourse = courseQuery.refetch;
  const refetchLesson = lessonQuery.refetch;

  const refreshCourse = useCallback(() => {
    resetCoursePolling();
    void refetchCourse();

    if (selectedLessonId !== null) {
      void refetchLesson();
    }
  }, [refetchCourse, refetchLesson, resetCoursePolling, selectedLessonId]);

  const openLessonEmptyState = resolveOpenLessonEmptyState({
    contentIsNull: lessonQuery.data?.content === null,
    coursePollStalled,
    generationFailed: selectedLesson?.generationFailed === true,
    onRefresh: refreshCourse,
    onRetryGeneration: () => {
      if (selectedLessonId !== null) {
        void queueNextLesson(selectedLessonId);
      }
    },
    queueState: openLessonQueue,
  });

  return {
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
  };
}
