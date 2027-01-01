import { useQuery } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";

import { courseNeedsContentPolling } from "@/routes/_app/-course-page";
import { useTRPC } from "@/utils/trpc";

import {
  coursePollInterval,
  courseProgressFingerprint,
} from "./course-polling";

export function useCourseDetailQuery(courseId: string) {
  const trpc = useTRPC();

  const [pollState, setPollState] = useState<{
    readonly courseId: string;
    readonly stalled: boolean;
  }>({ courseId, stalled: false });

  const coursePollStalled =
    pollState.courseId === courseId && pollState.stalled;

  const setCoursePollStalled = useCallback(
    (stalled: boolean) => {
      setPollState((current) =>
        current.courseId === courseId && current.stalled === stalled
          ? current
          : { courseId, stalled }
      );
    },
    [courseId]
  );

  const pollClockRef = useRef<{
    courseId: string;
    fingerprint: string;
    lastProgressAt: number;
    startedAt: number;
  } | null>(null);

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

  const resetCoursePolling = useCallback(() => {
    pollClockRef.current = null;
    setCoursePollStalled(false);
  }, [setCoursePollStalled]);

  return { coursePollStalled, courseQuery, resetCoursePolling };
}
