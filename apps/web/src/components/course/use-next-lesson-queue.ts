import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { OpenLessonQueueState } from "@/components/course/lesson-empty-reason";
import { useTRPC } from "@/utils/trpc";

import type { CourseSidebarSection, LessonLike } from "./course-lesson-model";

export function useNextLessonQueue({
  courseId,
  sections,
  selectedLesson,
  selectedLessonId,
}: {
  courseId: string;
  sections: readonly CourseSidebarSection[];
  selectedLesson: LessonLike | undefined;
  selectedLessonId: string | null;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const [openLessonState, setOpenLessonState] = useState<{
    readonly lessonId: string | null;
    readonly queue: OpenLessonQueueState;
  }>({
    lessonId: null,
    queue: { kind: "attempting" },
  });

  const setOpenLessonQueue = useCallback(
    (lessonId: string | null, queue: OpenLessonQueueState) => {
      setOpenLessonState({ lessonId, queue });
    },
    []
  );

  const scheduleNextLesson = useMutation(
    trpc.courses.scheduleNextLessonModule.mutationOptions()
  );

  const refreshLessonGeneration = useCallback(
    (lessonId: string) => {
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
                    lesson.id === lessonId && lesson.generationFailed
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
          lessonId,
        }),
      });
    },
    [courseId, queryClient, trpc]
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
      setOpenLessonQueue(lessonId, { kind: "attempting" });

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
            setOpenLessonQueue(lessonId, { kind: "generating" });
            scheduledLessonRef.current = {
              lessonId: outcome.lessonId,
              title: outcome.title,
            };
            refreshLessonGeneration(outcome.lessonId);
            break;
          }

          case "already-generating": {
            setOpenLessonQueue(lessonId, { kind: "generating" });
            refreshLessonGeneration(lessonId);
            break;
          }

          case "already-filled": {
            setOpenLessonQueue(lessonId, { kind: "generating" });
            break;
          }

          case "nothing-ahead": {
            setOpenLessonQueue(lessonId, { kind: "not-generating" });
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

        setOpenLessonQueue(lessonId, { kind: "queue-failed" });
        toast.error("Couldn't queue the next lesson");
      }
    },
    [courseId, refreshLessonGeneration, scheduleNextLesson, setOpenLessonQueue]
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
      toast.success(
        scheduledLesson.lessonId === selectedLessonId
          ? `Lesson ready — ${scheduledLesson.title}`
          : `Next lesson ready — ${scheduledLesson.title}`
      );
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

  const openLessonQueue: OpenLessonQueueState =
    openLessonState.lessonId === selectedLessonId
      ? openLessonState.queue
      : { kind: "attempting" };

  return { openLessonQueue, queueNextLesson };
}
