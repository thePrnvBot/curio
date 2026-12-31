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
        <p className="text-destructive text-xs">
          Couldn’t download the narration voice. Check your connection and try
          again.
        </p>
        <Button onClick={onAccept} size="sm" variant="outline">
          Retry download
        </Button>
      </div>
    );
  }

  if (state.kind === "loading") {
    return (
      <output className="mt-3 block space-y-2">
        <p className="text-muted-foreground text-xs">
          {state.percent === 0
            ? "Preparing the narration voice…"
            : "Downloading the narration voice…"}
        </p>
        <progress
          aria-label="Narration voice download progress"
          className="accent-brand block h-1 w-full max-w-xs"
          max={100}
          value={state.percent}
        />
      </output>
    );
  }

  return (
    <output className="text-muted-foreground mt-3 block text-xs">
      {state.kind === "ready"
        ? "Narration voice is downloaded and ready."
        : "Preparing the narration voice…"}
    </output>
  );
}
