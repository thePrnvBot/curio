import { Button } from "@curio/ui/components/button";

import { SettingsInfoIcon } from "@/components/settings-help-title";
import type { VoiceModelDownloadState } from "@/utils/voice/voice-manager";

export function NarrationModelDownloadDisclosure({
  consented,
  failure,
  onAccept,
  state,
}: {
  consented: boolean;
  failure: string | null;
  onAccept: () => void;
  state: VoiceModelDownloadState;
}) {
  if (!consented) {
    return (
      <div className="border-border/80 mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <SettingsInfoIcon
          description="Narration needs the Kokoro voice model — a one-time download of roughly 80 MB on the CPU engine, up to 330 MB when a graphics card is available. Nothing is downloaded until you agree."
          label="Narration download"
        />
        <Button onClick={onAccept} size="sm" variant="outline">
          Download voice
        </Button>
      </div>
    );
  }

  if (failure !== null) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-3" role="alert">
        <p className="text-destructive min-w-0 text-xs break-words">
          Couldn’t prepare the narration voice. Check your connection or GPU
          settings and try again.
        </p>
        <Button onClick={onAccept} size="sm" variant="outline">
          Retry download
        </Button>
      </div>
    );
  }

  if (state.kind === "idle") {
    return (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground min-w-0 flex-1 text-xs">
          Narration prepares when you open a narrated lesson, or you can prepare
          it now.
        </p>
        <Button onClick={onAccept} size="sm" variant="outline">
          Prepare voice
        </Button>
      </div>
    );
  }

  if (state.kind === "loading") {
    const clampedPercent = Math.max(
      0,
      Math.min(100, Math.round(state.percent))
    );

    return (
      <output aria-busy="true" className="mt-3 block space-y-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted-foreground text-xs">
            {clampedPercent === 0
              ? "Preparing the narration voice…"
              : "Downloading the narration voice…"}
          </p>
          <span className="text-foreground font-mono text-xs tabular-nums">
            {`${clampedPercent}%`}
          </span>
        </div>
        <progress
          aria-label="Narration voice download progress"
          className="accent-brand block h-1 w-full max-w-xs"
          max={100}
          value={clampedPercent}
        />
      </output>
    );
  }

  return (
    <output className="text-muted-foreground mt-3 block text-xs">
      Narration voice is downloaded and ready.
    </output>
  );
}
