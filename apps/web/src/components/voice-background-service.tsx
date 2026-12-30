import { useEffect, useRef, useState } from "react";

import { useTRPCClient } from "@/utils/trpc";
import {
  hasVoiceDownloadConsent,
  subscribeToVoiceDownloadConsent,
} from "@/utils/voice-download-consent";
import { runVoiceBackgroundSweep } from "@/utils/voice/voice-background";
import {
  getOrSynthesizeUtterance,
  hasCachedUtterance,
  isForegroundNarrationActive,
  readVoicePreferences,
  restartVoiceWorker,
  stopVoiceWorker,
  subscribeToVoicePreferences,
  warmVoiceWorker,
} from "@/utils/voice/voice-manager";
import type { VoicePreferences } from "@/utils/voice/voice-manager";
import { narrationLog } from "@/utils/voice/voice-playback";

/** How often to look for lessons generated since the last pass. Cached lines
 * make a repeat sweep mostly IndexedDB probes. */
const RESWEEP_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Keeps narration alive outside the course page. Mounted in the authenticated
 * layout, so navigating between chats, courses, settings and the dashboard
 * never tears down the worker or the prefill queue. It also owns the GPU
 * preference lifecycle: changing the adapter restarts the worker so the next
 * load uses the new device.
 *
 * The model weights only download after the learner accepts the
 * disclosure in Settings; until then this service stays idle even when
 * narration is enabled.
 */
export function VoiceBackgroundService(): null {
  const trpcClient = useTRPCClient();
  const [preferences, setPreferences] =
    useState<VoicePreferences>(readVoicePreferences);
  const [modelConsent, setModelConsent] = useState(hasVoiceDownloadConsent);

  useEffect(
    () =>
      subscribeToVoicePreferences(() => {
        setPreferences(readVoicePreferences());
      }),
    []
  );

  useEffect(
    () =>
      subscribeToVoiceDownloadConsent(() => {
        setModelConsent(hasVoiceDownloadConsent());
      }),
    []
  );

  // The worker is configured when it boots, so an adapter change needs a new
  // worker. Model weights stay in the browser cache across the restart.
  const gpuPreferenceRef = useRef(preferences.gpuPreference);
  useEffect(() => {
    if (gpuPreferenceRef.current === preferences.gpuPreference) {
      return;
    }
    gpuPreferenceRef.current = preferences.gpuPreference;
    narrationLog("gpu preference changed -> restarting worker");
    restartVoiceWorker();
  }, [preferences.gpuPreference]);

  // Stop background work if the authenticated shell goes away (logout).
  useEffect(
    () => () => {
      stopVoiceWorker("authenticated shell unmounted");
    },
    []
  );

  useEffect(() => {
    const { enabled, gpuPreference, speed, voiceId } = preferences;
    if (!enabled) {
      stopVoiceWorker("narration disabled");
      return;
    }
    if (!modelConsent) {
      // The settings page owns the disclosure; nothing downloads until the
      // learner accepts it, and the sweep would boot (and download) the
      // worker just like a warm, so it stays idle too.
      narrationLog("narration enabled, waiting for model download consent");
      return;
    }
    narrationLog(
      "background narration active:",
      voiceId,
      `${speed}x`,
      gpuPreference
    );

    let cancelled = false;
    let sweepRunning = false;

    const sweep = async (): Promise<void> => {
      if (sweepRunning || cancelled) {
        return;
      }
      // Never start a background pass while a lesson is being spoken: the
      // first prefetch request would otherwise queue ahead of the next line.
      if (isForegroundNarrationActive()) {
        narrationLog("background sweep deferred: narration playing");
        return;
      }
      sweepRunning = true;
      try {
        const result = await runVoiceBackgroundSweep({
          getCourse: async (courseId) =>
            await trpcClient.courses.get.query({ courseId }),
          getLesson: async ({ courseId, lessonId }) =>
            await trpcClient.courses.getLesson.query({ courseId, lessonId }),
          isCancelled: () => cancelled,
          listCourses: async () => await trpcClient.courses.list.query(),
          isCached: (text) => hasCachedUtterance(text, readVoicePreferences()),
          shouldYield: isForegroundNarrationActive,
          synthesize: async (text) =>
            (await getOrSynthesizeUtterance(
              text,
              readVoicePreferences(),
              "background"
            )) !== null,
        });
        if (!result.cancelled) {
          narrationLog(
            "background sweep:",
            `${result.linesQueued} lines across ${result.lessonsVisited} lessons`,
            result.failedLessons === 0
              ? ""
              : `(${result.failedLessons} skipped)`
          );
        }
      } catch (sweepError: unknown) {
        narrationLog(
          "background sweep failed:",
          sweepError instanceof Error ? sweepError.message : sweepError
        );
      }
      sweepRunning = false;
    };

    // Load the model before the first lesson is opened, then keep filling
    // voice lines for every guided lesson in the active course(s).
    warmVoiceWorker();
    void sweep();
    const interval = window.setInterval(() => {
      void sweep();
    }, RESWEEP_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [modelConsent, preferences, trpcClient]);

  return null;
}
