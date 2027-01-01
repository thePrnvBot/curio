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

const LANGUAGE_CODE_SET = new Set<string>(LANGUAGE_CODES);

const SPEED_OPTIONS: readonly number[] = [0.8, 1, 1.1, 1.25, 1.5];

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

  const hasSelectedVoice = voiceCatalog.some(
    (entry) =>
      entry.voiceId === narrationPreferences.voiceId &&
      LANGUAGE_CODE_SET.has(entry.languageCode)
  );

  const speedOptions = SPEED_OPTIONS.includes(narrationPreferences.speed)
    ? SPEED_OPTIONS
    : [...SPEED_OPTIONS, narrationPreferences.speed].toSorted(
        (first, second) => first - second
      );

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
            value={
              voiceCatalogState === "ready" ? narrationPreferences.voiceId : ""
            }
          >
            {voiceCatalogState === "loading" && (
              <option value="">Loading voices…</option>
            )}
            {voiceCatalogState === "error" && (
              <option value="">Voice catalog unavailable</option>
            )}
            {voiceCatalogState === "ready" && !hasSelectedVoice ? (
              <option value={narrationPreferences.voiceId}>
                {`Unavailable voice (${narrationPreferences.voiceId})`}
              </option>
            ) : null}
            {voiceCatalogState === "ready"
              ? LANGUAGE_CODES.map((languageCode) => {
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
                })
              : null}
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
            {speedOptions.map((speed) => (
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
