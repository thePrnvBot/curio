import { Button } from "@curio/ui/components/button";

import { playInteractionCue } from "@/utils/sound";
import { VOICE_GPU_PREFERENCES } from "@/utils/voice/voice-cache";

import { NarrationGpuOptions } from "./narration-gpu-options";
import { SettingsRow, SettingsSelect } from "./settings-primitives";
import type { NarrationSettingsState } from "./use-narration-settings";

export function NarrationGpuRow({
  narration,
}: {
  narration: NarrationSettingsState;
}) {
  const {
    gpuDetection,
    gpuDetectionFailed,
    gpuStatus,
    isNarrationEnabled,
    narrationPreferences,
    retryGpuDetection,
    updatePreferences,
  } = narration;

  return (
    <SettingsRow
      description="Choose the graphics card (GPU) that creates narration audio. A faster card gets lessons speaking sooner; the CPU option works everywhere but is slower. Changes apply right away, and audio you've already generated is kept."
      title="Narration GPU"
    >
      <div className="space-y-2">
        <SettingsSelect
          aria-label="Narration GPU"
          className="w-full max-w-72"
          disabled={
            !isNarrationEnabled ||
            (gpuDetection === null && !gpuDetectionFailed)
          }
          onChange={(changeEvent) => {
            playInteractionCue("select", { emphasis: "subtle" });

            const selectedGpuPreference = VOICE_GPU_PREFERENCES.find(
              (preference) => preference === changeEvent.target.value
            );

            if (selectedGpuPreference !== undefined) {
              updatePreferences({ gpuPreference: selectedGpuPreference });
            }
          }}
          value={narrationPreferences.gpuPreference}
        >
          <NarrationGpuOptions
            detectionFailed={gpuDetectionFailed}
            enabled={isNarrationEnabled}
            gpuDetection={gpuDetection}
            gpuPreference={narrationPreferences.gpuPreference}
          />
        </SettingsSelect>
        {gpuStatus === null ? null : (
          <div className="flex flex-wrap items-start gap-2">
            <p
              className={`min-w-48 flex-1 text-xs leading-relaxed break-words ${
                gpuDetectionFailed
                  ? "text-destructive"
                  : "text-muted-foreground"
              }`}
              role={gpuDetectionFailed ? "alert" : "status"}
            >
              {gpuStatus}
            </p>
            {gpuDetectionFailed ? (
              <Button onClick={retryGpuDetection} size="sm" variant="outline">
                Retry detection
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </SettingsRow>
  );
}
