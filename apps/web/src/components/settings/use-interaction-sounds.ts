import { useEffect, useReducer } from "react";
import { toast } from "sonner";

import { soundToggleReducer } from "@/routes/_app/-settings-sound-state";
import {
  disableInteractionSounds,
  enableInteractionSounds,
  playInteractionCue,
  soundSettingEnabled,
} from "@/utils/sound";

export function useInteractionSounds() {
  const [soundState, dispatchSound] = useReducer(soundToggleReducer, {
    kind: "uninitialized",
  });

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      dispatchSound({ type: "hydrate", enabled: soundSettingEnabled() });
    });

    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);

  async function toggleSound() {
    if (soundState.kind === "enabled") {
      disableInteractionSounds();
      dispatchSound({ type: "request-disable" });
      playInteractionCue("toggle", { emphasis: "subtle" });

      return;
    }

    dispatchSound({ type: "request-enable" });

    try {
      const unlocked = await enableInteractionSounds();

      if (unlocked) {
        dispatchSound({ type: "enable-succeeded" });
        playInteractionCue("toggle");
      } else {
        dispatchSound({ type: "enable-failed" });
        toast.error("Audio is unavailable in this browser");
      }
    } catch {
      dispatchSound({ type: "enable-failed" });
    }
  }

  return { soundState, toggleSound };
}
