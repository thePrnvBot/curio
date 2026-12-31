import { LessonNarrationRow } from "./lesson-narration-row";
import { NarrationGpuRow } from "./narration-gpu-row";
import { useNarrationSettings } from "./use-narration-settings";

export function NarrationSettings({
  soundHydrated,
}: {
  soundHydrated: boolean;
}) {
  const narration = useNarrationSettings();

  return (
    <>
      <LessonNarrationRow narration={narration} soundHydrated={soundHydrated} />
      <NarrationGpuRow narration={narration} />
    </>
  );
}
