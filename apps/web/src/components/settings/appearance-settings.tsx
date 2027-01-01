import { Skeleton } from "@curio/ui/components/skeleton";

import type { SoundToggleState } from "@/routes/_app/-settings-sound-state";

import { SettingSwitch, SettingsRow } from "./settings-primitives";

export function AppearanceSettings({
  onToggleSound,
  soundState,
}: {
  onToggleSound: () => Promise<void>;
  soundState: SoundToggleState;
}) {
  return (
    <SettingsRow
      description="Soft sounds as you click, select, and save. Browsers only allow audio after a click, so turning this on is all that's needed."
      title="Interaction sounds"
    >
      {soundState.kind === "uninitialized" ? (
        <Skeleton className="my-3 h-5 w-9" rounding="full" />
      ) : (
        <div className="space-y-2">
          <SettingSwitch
            ariaLabel="Interaction sounds"
            busy={soundState.kind === "enabling"}
            checked={soundState.kind === "enabled"}
            disabled={soundState.kind === "enabling"}
            onToggle={() => {
              void onToggleSound();
            }}
          />
          {soundState.kind === "unavailable" ? (
            <output className="text-destructive block text-xs break-words">
              Audio is unavailable in this browser. Turn the switch on again to
              retry.
            </output>
          ) : null}
        </div>
      )}
    </SettingsRow>
  );
}
