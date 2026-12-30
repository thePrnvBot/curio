
import { PolySynth, Synth, Volume, getContext, now, start } from "tone";

export type SoundName =
  | "close"
  | "error"
  | "navigate"
  | "ready"
  | "select"
  | "success"
  | "tap"
  | "toggle";

export type Emphasis = "subtle" | "normal" | "strong";

export interface PlayOptions {
  /** Directional cues (select) flip their pitch contour. */
  readonly direction?: "forward" | "back";
  readonly emphasis?: Emphasis;
}

const SOUND_PREFERENCE_KEY = "curio-sound-enabled";

let preferenceCache: boolean | null = null;

function readPreference() {
  if (typeof window === "undefined") {
    return false;
  }

  return window.localStorage.getItem(SOUND_PREFERENCE_KEY) === "enabled";
}

function preferenceEnabled() {
  const enabled = preferenceCache ?? readPreference();
  preferenceCache = enabled;

  return enabled;
}

export function soundSettingEnabled() {
  return preferenceEnabled();
}

export function disableInteractionSounds() {
  preferenceCache = false;
  window.localStorage.setItem(SOUND_PREFERENCE_KEY, "disabled");
}


let masterVolume: Volume | null = null;
let cueSynth: PolySynth | null = null;

function ensureEngine() {
  if (typeof window === "undefined") {
    return null;
  }

  if (cueSynth === null || masterVolume === null) {
    masterVolume = new Volume(-8).toDestination();
    cueSynth = new PolySynth(Synth, {
      envelope: {
        attack: 0.002,
        decay: 0.14,
        release: 0.2,
        sustain: 0.03,
      },
      oscillator: { type: "triangle" },
    }).connect(masterVolume);
    cueSynth.maxPolyphony = 12;
  }

  return cueSynth;
}

let unlockAttempt: Promise<boolean> | null = null;

async function unlockSounds() {
  if (unlockAttempt !== null) {
    return await unlockAttempt;
  }

  const attempt = (async () => {
    try {
      await start();
      ensureEngine();

      return getContext().state === "running";
    } catch {
      return false;
    }
  })();

  unlockAttempt = attempt;

  try {
    return await attempt;
  } finally {
    unlockAttempt = null;
  }
}


function buildCue(name: SoundName, direction?: "forward" | "back") {
  switch (name) {
    case "close": {
      return [
        { at: 0, duration: 0.08, note: "E5" },
        { at: 0.07, duration: 0.12, note: "C5" },
      ];
    }

    case "error": {
      return [
        { at: 0, duration: 0.16, note: "C4" },
        { at: 0.09, duration: 0.2, note: "F#3" },
      ];
    }

    case "navigate": {
      return [
        { at: 0, duration: 0.07, note: "G5" },
        { at: 0.07, duration: 0.09, note: "C6" },
      ];
    }

    case "ready": {
      return [
        { at: 0, duration: 0.1, note: "C5" },
        { at: 0.07, duration: 0.1, note: "E5" },
        { at: 0.14, duration: 0.16, note: "G5" },
      ];
    }

    case "select": {
      const first = direction === "back" ? "A5" : "E5";
      const second = direction === "back" ? "E5" : "A5";

      return [
        { at: 0, duration: 0.07, note: first },
        { at: 0.06, duration: 0.09, note: second },
      ];
    }

    case "success": {
      return [
        { at: 0, duration: 0.09, note: "C5" },
        { at: 0.08, duration: 0.09, note: "E5" },
        { at: 0.16, duration: 0.09, note: "G5" },
        { at: 0.24, duration: 0.16, note: "C6" },
      ];
    }

    case "tap": {
      return [{ at: 0, duration: 0.05, note: "C6" }];
    }

    case "toggle": {
      return [{ at: 0, duration: 0.09, note: "A5" }];
    }

    default: {
      return [];
    }
  }
}

const VELOCITY_BY_EMPHASIS: Record<Emphasis, number> = {
  normal: 0.5,
  strong: 0.85,
  subtle: 0.22,
};


/** Play an outcome cue from code. Respects the global enabled setting and is
 * a no-op until the AudioContext has been unlocked by a gesture. */
export function playInteractionCue(name: SoundName, options?: PlayOptions) {
  if (!preferenceEnabled() || getContext().state !== "running") {
    return;
  }

  const synth = ensureEngine();

  if (synth === null) {
    return;
  }

  const emphasis = options?.emphasis ?? "normal";
  const velocity = VELOCITY_BY_EMPHASIS[emphasis];
  const playbackTime = now();

  for (const cueNote of buildCue(name, options?.direction)) {
    synth.triggerAttackRelease(
      cueNote.note,
      cueNote.duration,
      playbackTime + cueNote.at,
      velocity
    );
  }
}

/** Save + enable interaction sounds from a user gesture; returns whether the
 * browser actually unlocked audio. */
export async function enableInteractionSounds() {
  window.localStorage.setItem(SOUND_PREFERENCE_KEY, "enabled");
  preferenceCache = true;

  return await unlockSounds();
}

const gestureUnlockHandler = () => {
  if (getContext().state === "running" || !preferenceEnabled()) {
    return;
  }

  void unlockSounds();
};

const storageSyncHandler = (event: StorageEvent) => {
  if (event.key === SOUND_PREFERENCE_KEY) {
    preferenceCache = null;
  }
};

const delegatedClickHandler = (event: MouseEvent) => {
  if (!preferenceEnabled()) {
    return;
  }

  const target =
    event.target instanceof HTMLElement ? event.target : null;

  if (target?.closest("[data-cue]") === null) {
    return;
  }

  playInteractionCue("navigate");
};

/** Bind once from the root layout: the first-gesture context unlock and the
 * delegated `data-cue` click sounds. Returns the unbind cleanup. */
export function bindInteractionSounds() {
  window.addEventListener("pointerdown", gestureUnlockHandler );
  window.addEventListener("keydown", gestureUnlockHandler );
  document.addEventListener("click", delegatedClickHandler);
  window.addEventListener("storage", storageSyncHandler);

  return () => {
    window.removeEventListener("pointerdown", gestureUnlockHandler);
    window.removeEventListener("keydown", gestureUnlockHandler);
    document.removeEventListener("click", delegatedClickHandler);
    window.removeEventListener("storage", storageSyncHandler);
  };
}
