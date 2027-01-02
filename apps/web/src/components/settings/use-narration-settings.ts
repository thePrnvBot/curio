import { useEffect, useState } from "react";

import { logger } from "@/utils/logger";
import { playInteractionCue } from "@/utils/sound";
import {
  grantVoiceDownloadConsent,
  hasVoiceDownloadConsent,
  subscribeToVoiceDownloadConsent,
} from "@/utils/voice-download-consent";
import { detectVoiceGpus, isWindowsPlatform } from "@/utils/voice/voice-gpu";
import type { VoiceGpuDetection } from "@/utils/voice/voice-gpu";
import {
  getVoiceCatalog,
  getVoiceCatalogSnapshot,
  getVoiceModelDownloadState,
  getVoiceStatusSnapshot,
  readVoicePreferences,
  saveVoicePreferences,
  subscribeToVoiceModelDownload,
  subscribeToVoicePreferences,
  subscribeToVoiceStatus,
  warmVoiceWorker,
} from "@/utils/voice/voice-manager";
import type {
  VoiceManagerStatus,
  VoiceModelDownloadState,
  VoicePreferences,
} from "@/utils/voice/voice-manager";
import type { VoiceCatalogEntry } from "@/utils/voice/voice-worker-protocol";

function gpuStatusMessage(detection: VoiceGpuDetection | null) {
  if (detection === null) {
    return "Looking for graphics cards…";
  }

  if (!detection.webgpuAvailable) {
    return "This browser can't use a graphics card for narration, so Curio will use the CPU instead. Lessons still play, but audio may take longer to start.";
  }

  if (detection.adapters.length === 0) {
    return "No graphics card was found for narration, so Curio will use the CPU. Lessons still play, but audio may take longer to start.";
  }

  const selectionNote = detection.namesHidden
    ? "Your browser hides graphics card names, so Curio lists the adapter choices it exposes without names."
    : "Curio uses the graphics card selected here.";

  if (isWindowsPlatform()) {
    return `${selectionNote} On Windows, a browser generally uses one GPU for the whole browser and cannot switch cards per page. To use your dedicated NVIDIA or AMD card, set your browser to High performance in Windows Settings → System → Display → Graphics, then restart the browser.`;
  }

  return `${selectionNote} Changing the GPU restarts narration with that adapter.`;
}

function acceptVoiceDownload() {
  playInteractionCue("toggle", { emphasis: "subtle" });
  grantVoiceDownloadConsent();
  warmVoiceWorker();
}

export function useNarrationSettings() {
  const [narrationPreferences, setNarrationPreferences] =
    useState<VoicePreferences>(readVoicePreferences);

  const [voiceCatalog, setVoiceCatalog] = useState<
    readonly VoiceCatalogEntry[]
  >(() => getVoiceCatalogSnapshot() ?? []);

  const [voiceCatalogState, setVoiceCatalogState] = useState<
    "loading" | "ready" | "error"
  >(() => (getVoiceCatalogSnapshot() === null ? "loading" : "ready"));

  const [voiceCatalogAttempt, setVoiceCatalogAttempt] = useState(0);

  const [gpuDetection, setGpuDetection] = useState<VoiceGpuDetection | null>(
    null
  );

  const [gpuDetectionFailed, setGpuDetectionFailed] = useState(false);
  const [gpuDetectionAttempt, setGpuDetectionAttempt] = useState(0);

  const [voiceDownloadState, setVoiceDownloadState] =
    useState<VoiceModelDownloadState>(getVoiceModelDownloadState);

  const [voiceStatus, setVoiceStatus] = useState<VoiceManagerStatus>(
    getVoiceStatusSnapshot
  );

  const [narrationModelConsented, setNarrationModelConsented] = useState(
    hasVoiceDownloadConsent
  );

  useEffect(() => {
    const unsubscribe = subscribeToVoicePreferences(() => {
      setNarrationPreferences(readVoicePreferences());
    });

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(
    () =>
      subscribeToVoiceDownloadConsent(() => {
        setNarrationModelConsented(hasVoiceDownloadConsent());
      }),
    []
  );

  useEffect(() => {
    let cancelled = false;

    async function loadVoiceCatalog() {
      try {
        const catalog = await getVoiceCatalog();

        if (!cancelled) {
          setVoiceCatalog(catalog);
          setVoiceCatalogState("ready");
        }
      } catch (error: unknown) {
        logger.warn("Failed to load narration voice catalog", error);

        if (!cancelled) {
          setVoiceCatalogState("error");
        }
      }
    }

    if (voiceCatalogAttempt !== 0 || getVoiceCatalogSnapshot() === null) {
      void loadVoiceCatalog();
    }

    return () => {
      cancelled = true;
    };
  }, [voiceCatalogAttempt]);

  useEffect(() => {
    let cancelled = false;

    if (narrationPreferences.enabled) {
      void (async () => {
        try {
          const detection = await detectVoiceGpus();

          if (!cancelled) {
            setGpuDetection(detection);
            setGpuDetectionFailed(false);
          }
        } catch (error: unknown) {
          logger.warn(
            `Failed to detect narration GPUs (attempt ${gpuDetectionAttempt})`,
            error
          );

          if (!cancelled) {
            setGpuDetection(null);
            setGpuDetectionFailed(true);
          }
        }
      })();
    }

    return () => {
      cancelled = true;
    };
  }, [gpuDetectionAttempt, narrationPreferences.enabled]);

  useEffect(() => {
    const unsubscribeDownload = subscribeToVoiceModelDownload(
      setVoiceDownloadState
    );

    const unsubscribeStatus = subscribeToVoiceStatus(setVoiceStatus);

    return () => {
      unsubscribeDownload();
      unsubscribeStatus();
    };
  }, []);

  function updatePreferences(patch: Partial<VoicePreferences>) {
    if (patch.enabled === true && !narrationPreferences.enabled) {
      setGpuDetection(null);
      setGpuDetectionFailed(false);
    }

    saveVoicePreferences({ ...narrationPreferences, ...patch });
  }

  function retryVoiceCatalog() {
    setVoiceCatalogState("loading");
    setVoiceCatalogAttempt((attempt) => attempt + 1);
  }

  function retryGpuDetection() {
    setGpuDetection(null);
    setGpuDetectionFailed(false);
    setGpuDetectionAttempt((attempt) => attempt + 1);
  }

  const isNarrationEnabled = narrationPreferences.enabled;
  let gpuStatus: string | null = null;

  if (isNarrationEnabled) {
    if (gpuDetectionFailed) {
      gpuStatus =
        narrationPreferences.gpuPreference === "wasm"
          ? "Could not inspect graphics cards. Curio will use the CPU for narration."
          : "Could not inspect graphics cards. The browser's default will be used.";
    } else {
      gpuStatus = gpuStatusMessage(gpuDetection);
    }
  }

  return {
    acceptDownload: acceptVoiceDownload,
    gpuDetection,
    gpuDetectionFailed,
    gpuStatus,
    isNarrationEnabled,
    narrationModelConsented,
    narrationPreferences,
    retryGpuDetection,
    retryVoiceCatalog,
    updatePreferences,
    voiceCatalog,
    voiceCatalogState,
    voiceDownloadState,
    voiceStatus,
  };
}

export type NarrationSettingsState = ReturnType<typeof useNarrationSettings>;
