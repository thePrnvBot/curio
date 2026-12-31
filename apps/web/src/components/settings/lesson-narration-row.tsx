import { Button } from "@curio/ui/components/button";
import { Skeleton } from "@curio/ui/components/skeleton";

import { playInteractionCue } from "@/utils/sound";

import { NarrationModelDownloadDisclosure } from "./narration-download-disclosure";
import {
  SettingSwitch,
  SettingsRow,
  SettingsSelect,
} from "./settings-primitives";
import type { NarrationSettingsState } from "./use-narration-settings";

const LANGUAGE_CODES = [
  "en-us",
  "en-gb",
  "ja",
  "zh",
  "es",
  "fr-fr",
  "hi",
  "it",
  "pt-br",
] as const;

function compareVoiceGrades(first: string, second: string) {
  if (first === "") {
    return 1;
  }

  if (second === "") {
    return -1;
  }

  return first.localeCompare(second);
}

export function LessonNarrationRow({
  narration,
  soundHydrated,
}: {
  narration: NarrationSettingsState;
  soundHydrated: boolean;
}) {
  const {
    acceptDownload,
    isNarrationEnabled,
    narrationModelConsented,
    narrationPreferences,
    retryVoiceCatalog,
    updatePreferences,
    voiceCatalog,
    voiceCatalogState,
    voiceDownloadState,
    voiceStatus,
  } = narration;

  return (
    <SettingsRow
      description="Have guided lessons read aloud in the voice and at the speed you choose."
      title="Lesson narration"
    >
      {soundHydrated ? (
        <div className="flex flex-wrap items-center gap-3">
          <SettingSwitch
            ariaLabel="Lesson narration"
            checked={isNarrationEnabled}
            onToggle={() => {
              playInteractionCue("toggle", { emphasis: "subtle" });
              updatePreferences({ enabled: !narrationPreferences.enabled });
            }}
          />
          <SettingsSelect
            aria-label="Narration voice"
            className="w-60 max-w-full"
            disabled={!isNarrationEnabled || voiceCatalogState !== "ready"}
            onChange={(changeEvent) => {
              playInteractionCue("select", { emphasis: "subtle" });
              updatePreferences({ voiceId: changeEvent.target.value });
            }}
            value={narrationPreferences.voiceId}
          >
            {voiceCatalogState === "loading" && (
              <option value="">Loading voices…</option>
            )}
            {voiceCatalogState === "error" && (
              <option value="">Voice catalog unavailable</option>
            )}
            {LANGUAGE_CODES.map((languageCode) => {
              const languageVoices = voiceCatalog.filter(
                (entry) => entry.languageCode === languageCode
              );

              if (languageVoices.length === 0) {
                return null;
              }

              return (
                <optgroup label={languageCode} key={languageCode}>
                  {languageVoices
                    .toSorted((first, second) =>
                      compareVoiceGrades(first.grade, second.grade)
                    )
                    .map((entry) => (
                      <option key={entry.voiceId} value={entry.voiceId}>
                        {entry.displayName}
                        {entry.grade === "" ? "" : ` · ${entry.grade}`}
                      </option>
                    ))}
                </optgroup>
              );
            })}
          </SettingsSelect>
          <SettingsSelect
            aria-label="Narration speed"
            className="w-20"
            disabled={!isNarrationEnabled}
            onChange={(changeEvent) => {
              playInteractionCue("select", { emphasis: "subtle" });
              updatePreferences({ speed: Number(changeEvent.target.value) });
            }}
            value={narrationPreferences.speed}
          >
            {[0.8, 1, 1.1, 1.25, 1.5].map((speed) => (
              <option key={speed} value={speed}>
                {`${speed}x`}
              </option>
            ))}
          </SettingsSelect>
        </div>
      ) : (
        <Skeleton className="h-8 w-full" />
      )}
      {voiceCatalogState === "error" ? (
        <div className="mt-3 flex flex-wrap items-center gap-3" role="alert">
          <p className="text-destructive text-xs">
            Couldn’t load the narration voices.
          </p>
          <Button onClick={retryVoiceCatalog} size="sm" variant="outline">
            Retry voices
          </Button>
        </div>
      ) : null}
      {soundHydrated && isNarrationEnabled ? (
        <NarrationModelDownloadDisclosure
          consented={narrationModelConsented}
          failure={
            voiceDownloadState.kind !== "ready" &&
            voiceStatus.kind === "voice-failed"
              ? voiceStatus.message
              : null
          }
          onAccept={acceptDownload}
          state={voiceDownloadState}
        />
      ) : null}
    </SettingsRow>
  );
}
