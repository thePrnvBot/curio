import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  bindInteractionSounds,
  disableInteractionSounds,
  enableInteractionSounds,
  soundSettingEnabled,
} from "./sound";

const { startMock, fakeVolume, fakePolySynth } = vi.hoisted(() => ({
  // Plain factories instead of classes: `new` on a function that returns an
  // object yields that object, which is all the sound engine needs.
  fakePolySynth: () => ({
    connect: () => ({}),
    triggerAttackRelease: () => {},
  }),
  fakeVolume: () => ({ toDestination: () => ({}) }),
  startMock: vi.fn(() => Promise.resolve()),
}));
const { audioContext } = vi.hoisted(() => ({
  audioContext: {
    // Mutable so tests can flip the context between suspended and running
    // the way a real AudioContext would.
    state: "suspended" as "closed" | "running" | "suspended",
  },
}));

vi.mock("tone", () => ({
  PolySynth: fakePolySynth,
  Synth: () => ({}),
  Volume: fakeVolume,
  getContext: () => audioContext,
  now: () => 0,
  start: startMock,
}));

/** Cross-tab change notification: the only path (besides the exported
 * setters) that re-reads the stored preference. */
function notifyPreferenceChanged(): void {
  window.dispatchEvent(
    new StorageEvent("storage", { key: "curio-sound-enabled" })
  );
}

function dispatchPointerDown(): void {
  window.dispatchEvent(new Event("pointerdown"));
}

describe("sound preferences", () => {
  beforeEach(() => {
    window.localStorage.clear();
    startMock.mockClear();
    audioContext.state = "suspended";
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it("is disabled by default (opt-in, first run silent)", () => {
    expect(soundSettingEnabled()).toBe(false);
  });

  it("is disabled after calling disableInteractionSounds", () => {
    disableInteractionSounds();
    expect(soundSettingEnabled()).toBe(false);
  });

  it("is enabled after the settings toggle turns sounds on", async () => {
    // The toggle is the real in-app enable path: it persists the choice
    // and attempts the browser unlock in one step.
    const unlocked = await enableInteractionSounds();
    expect(soundSettingEnabled()).toBe(true);
    // The fake context stays suspended, so the unlock honestly reports
    // that audio is not available yet.
    expect(unlocked).toBe(false);
  });

  it("does not treat unrelated stored values as enabled", () => {
    const unbind = bindInteractionSounds();
    window.localStorage.setItem("curio-sound-enabled", "yes");
    notifyPreferenceChanged();
    expect(soundSettingEnabled()).toBe(false);
    unbind();
  });
});

describe("gesture unlock binding", () => {
  beforeEach(() => {
    window.localStorage.clear();
    startMock.mockClear();
    audioContext.state = "suspended";
  });

  it("never attempts an unlock while sounds are disabled", () => {
    const getItemSpy = vi.spyOn(window.localStorage, "getItem");
    const unbind = bindInteractionSounds();

    dispatchPointerDown();
    dispatchPointerDown();

    expect(startMock).not.toHaveBeenCalled();
    // The disabled path reads the preference once, then every gesture
    // short-circuits on the cached value instead of hitting storage again.
    expect(getItemSpy.mock.calls.length).toBeLessThanOrEqual(1);

    getItemSpy.mockRestore();
    unbind();
  });

  it("unlocks once and short-circuits while the context is running", () => {
    window.localStorage.setItem("curio-sound-enabled", "enabled");
    const unbind = bindInteractionSounds();
    notifyPreferenceChanged();

    // Two gestures in the same tick join one in-flight unlock attempt.
    dispatchPointerDown();
    dispatchPointerDown();
    expect(startMock).toHaveBeenCalledTimes(1);

    // Once unlocked, the running context short-circuits every gesture.
    audioContext.state = "running";
    dispatchPointerDown();
    dispatchPointerDown();
    expect(startMock).toHaveBeenCalledTimes(1);

    unbind();
  });

  it("stops listening after unbind", () => {
    window.localStorage.setItem("curio-sound-enabled", "enabled");
    const unbind = bindInteractionSounds();
    notifyPreferenceChanged();

    unbind();
    dispatchPointerDown();

    expect(startMock).not.toHaveBeenCalled();
  });
});
