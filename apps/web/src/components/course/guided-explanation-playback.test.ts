import { describe, expect, it } from "vitest";

import {
  playbackControlKind,
  playbackControlLabel,
  showUpNextBlock,
} from "./guided-explanation-playback";

describe("playbackControlKind", () => {
  it("is playing while the explanation advances", () => {
    expect(playbackControlKind({ isLastStep: false, isPlaying: true })).toBe(
      "playing"
    );
  });

  it("is paused mid-lesson", () => {
    expect(playbackControlKind({ isLastStep: false, isPlaying: false })).toBe(
      "paused"
    );
  });

  it("is finished when the last step stops playing", () => {
    expect(playbackControlKind({ isLastStep: true, isPlaying: false })).toBe(
      "finished"
    );
  });

  it("stays playing on the last step until playback stops", () => {
    expect(playbackControlKind({ isLastStep: true, isPlaying: true })).toBe(
      "playing"
    );
  });
});

describe("playbackControlLabel", () => {
  it("labels each control with the action it performs", () => {
    expect(playbackControlLabel("playing")).toBe("Pause");
    expect(playbackControlLabel("paused")).toBe("Play");
    expect(playbackControlLabel("finished")).toBe("Replay");
  });
});

describe("showUpNextBlock", () => {
  it("appears once the final step has fully finished", () => {
    expect(
      showUpNextBlock({ isLastStep: true, isPlaying: false, stepProgress: 100 })
    ).toBe(true);
  });

  it("stays hidden while the last step is still playing", () => {
    expect(
      showUpNextBlock({ isLastStep: true, isPlaying: true, stepProgress: 100 })
    ).toBe(false);
  });

  it("stays hidden before the last step finishes", () => {
    expect(
      showUpNextBlock({
        isLastStep: false,
        isPlaying: false,
        stepProgress: 100,
      })
    ).toBe(false);
    expect(
      showUpNextBlock({ isLastStep: true, isPlaying: false, stepProgress: 40 })
    ).toBe(false);
  });
});
