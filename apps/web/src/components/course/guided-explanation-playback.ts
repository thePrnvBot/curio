/** Playback control state for the guided explanation player, kept pure so
 * the button row stays a rendering decision and the state machine is
 * testable without the narration/voice wiring. */

export type PlaybackControlKind = "playing" | "paused" | "finished";

/** Bulk cache filling should never compete with audio the learner is waiting
 * to hear. Active playback uses the one-sentence lookahead path instead. */
export function shouldPrefetchLessonVoice({
  isEnabled,
  isPlaying,
}: {
  readonly isEnabled: boolean;
  readonly isPlaying: boolean;
}): boolean {
  return isEnabled && !isPlaying;
}

export function playbackControlKind({
  isLastStep,
  isPlaying,
}: {
  readonly isLastStep: boolean;
  readonly isPlaying: boolean;
}): PlaybackControlKind {
  if (isPlaying) {
    return "playing";
  }
  return isLastStep ? "finished" : "paused";
}

/** What the main control says it does, in the button-verb convention. */
const PLAYBACK_CONTROL_LABELS: Record<PlaybackControlKind, string> = {
  finished: "Replay",
  paused: "Play",
  playing: "Pause",
};

export function playbackControlLabel(kind: PlaybackControlKind): string {
  return PLAYBACK_CONTROL_LABELS[kind];
}

/** The Up next/completion block appears only once the final step has fully
 * finished, so it never steals vertical space while the explanation plays. */
export function showUpNextBlock({
  isLastStep,
  isPlaying,
  stepProgress,
}: {
  readonly isLastStep: boolean;
  readonly isPlaying: boolean;
  readonly stepProgress: number;
}): boolean {
  return isLastStep && !isPlaying && stepProgress >= 100;
}
