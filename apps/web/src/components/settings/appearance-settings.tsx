import { Skeleton } from "@curio/ui/components/skeleton";
import { MonitorIcon, MoonStarIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import type { ReactElement } from "react";

import type { SoundToggleState } from "@/routes/_app/-settings-sound-state";
import { playInteractionCue } from "@/utils/sound";

import {
  SegmentedControl,
  SettingSwitch,
  SettingsRow,
} from "./settings-primitives";

const THEME_OPTIONS: {
  icon: ReactElement;
  label: string;
  theme: "dark" | "light" | "system";
}[] = [
  {
    icon: <SunIcon className="size-4" aria-hidden="true" />,
    label: "Light",
    theme: "light",
  },
  {
    icon: <MoonStarIcon className="size-4" aria-hidden="true" />,
    label: "Dark",
    theme: "dark",
  },
  {
    icon: <MonitorIcon className="size-4" aria-hidden="true" />,
    label: "System",
    theme: "system",
  },
];

export function AppearanceSettings({
  onToggleSound,
  soundState,
}: {
  onToggleSound: () => Promise<void>;
  soundState: SoundToggleState;
}) {
  const { theme, setTheme } = useTheme();

  return (
    <>
      <SettingsRow
        description="Follow your device's theme, or keep Curio light or dark."
        title="Appearance"
      >
        {soundState.kind === "uninitialized" ? (
          <Skeleton className="h-8 w-60" />
        ) : (
          <SegmentedControl
            ariaLabel="Theme"
            onSelect={(value) => {
              playInteractionCue("select", { emphasis: "subtle" });
              setTheme(value);
            }}
            options={THEME_OPTIONS.map((themeOption) => ({
              icon: themeOption.icon,
              label: themeOption.label,
              value: themeOption.theme,
            }))}
            value={theme ?? "system"}
          />
        )}
      </SettingsRow>

      <SettingsRow
        description="Soft sounds as you click, select, and save. Browsers only allow audio after a click, so turning this on is all that's needed."
        title="Interaction sounds"
      >
        {soundState.kind === "uninitialized" ? (
          <Skeleton className="my-3 h-5 w-9" rounding="full" />
        ) : (
          <SettingSwitch
            ariaLabel="Interaction sounds"
            checked={soundState.kind === "enabled"}
            disabled={soundState.kind === "enabling"}
            onToggle={() => {
              void onToggleSound();
            }}
          />
        )}
      </SettingsRow>
    </>
  );
}
