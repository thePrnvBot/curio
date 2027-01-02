import { useEffect, useRef, useState } from "react";

import {
  readVoicePreferences,
  restartVoiceWorker,
  stopVoiceWorker,
  subscribeToVoicePreferences,
} from "@/utils/voice/voice-manager";
import type { VoicePreferences } from "@/utils/voice/voice-manager";
import { narrationLog } from "@/utils/voice/voice-playback";

/**
 * Keeps the voice worker lifecycle tied to the authenticated layout without
 * eagerly downloading or synthesizing anything. Lessons warm the engine on
 * open and Settings warms it when the learner accepts the download disclosure.
 * Changing the GPU preference requires a fresh worker because ORT pins its
 * adapter and device once per worker.
 */
export function VoiceBackgroundService() {
  const [preferences, setPreferences] =
    useState<VoicePreferences>(readVoicePreferences);

  useEffect(
    () =>
      subscribeToVoicePreferences(() => {
        setPreferences(readVoicePreferences());
      }),
    []
  );

  const gpuPreferenceRef = useRef(preferences.gpuPreference);
  useEffect(() => {
    if (gpuPreferenceRef.current === preferences.gpuPreference) {
      return;
    }

    gpuPreferenceRef.current = preferences.gpuPreference;
    narrationLog("gpu preference changed -> restarting worker");
    restartVoiceWorker();
  }, [preferences.gpuPreference]);

  useEffect(
    () => () => {
      stopVoiceWorker("app shell unmounted");
    },
    []
  );

  useEffect(() => {
    if (!preferences.enabled) {
      stopVoiceWorker("narration disabled");
    }
  }, [preferences.enabled]);

  return null;
}
