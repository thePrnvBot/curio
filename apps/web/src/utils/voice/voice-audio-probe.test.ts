import { describe, expect, it } from "vitest";

import {
  audioLooksLikeSpeech,
  probeAudioSamples,
  statsAreSane,
  statsLookStatic,
  statsLookTruncated,
} from "./voice-audio-probe";

function makeSpeechSamples(length = 24_000) {
  const samples = new Float32Array(length);
  const windowSize = Math.max(1, Math.floor(length / 10));

  for (let windowIndex = 0; windowIndex < 10; windowIndex += 1) {
    const amplitude = windowIndex % 2 === 0 ? 0.6 : 0.05;
    const start = windowIndex * windowSize;

    const end =
      windowIndex === 9 ? length : Math.min(start + windowSize, length);

    for (let index = start; index < end; index += 1) {
      samples[index] = amplitude * Math.sin((index / 24) * Math.PI);
    }
  }

  return samples;
}

function makeStaticSamples() {
  const samples = new Float32Array(9600);

  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = 0.3 * Math.sin((index / 12) * Math.PI);
  }

  return samples;
}

function makeLateCorruptedSamples() {
  const samples = makeSpeechSamples(48_000);
  samples[30_000] = Number.NaN;

  return samples;
}

function makeTruncatedSamples() {
  const speech = makeSpeechSamples(36_000);
  const samples = new Float32Array(48_000);
  samples.set(speech, 0);

  return samples;
}

describe("probeAudioSamples", () => {
  it("measures full-clip speech statistics", () => {
    const stats = probeAudioSamples(makeSpeechSamples());
    expect(stats.probeLength).toBe(24_000);
    expect(stats.loudestWindowRms).toBeGreaterThan(3 * stats.quietestWindowRms);
    expect(stats.rms).toBeGreaterThan(0.01);
    expect(stats.tailRms).toBeGreaterThan(0.01);
  });

  it("handles empty buffers", () => {
    const stats = probeAudioSamples(new Float32Array(0));
    expect(stats.probeLength).toBe(0);
    expect(stats.tailRms).toBe(0);
  });
});

describe("statsAreSane", () => {
  it("passes sane speech", () => {
    expect(statsAreSane(probeAudioSamples(makeSpeechSamples()))).toBe(true);
  });

  it("catches NaN samples after the first second", () => {
    const stats = probeAudioSamples(makeLateCorruptedSamples());
    expect(stats.probeLength).toBe(48_000);
    expect(statsAreSane(stats)).toBe(false);
  });

  it("rejects NaN samples", () => {
    const stats: Parameters<typeof statsAreSane>[0] = {
      loudestWindowRms: 0.2,
      max: Number.NaN,
      min: -0.2,
      probeLength: 9600,
      quietestWindowRms: 0.02,
      rms: 0.1,
      tailRms: 0.08,
    };

    expect(statsAreSane(stats)).toBe(false);
  });

  it("rejects saturated peaks", () => {
    const stats: Parameters<typeof statsAreSane>[0] = {
      loudestWindowRms: 0.9,
      max: 8,
      min: -0.2,
      probeLength: 9600,
      quietestWindowRms: 0.3,
      rms: 0.4,
      tailRms: 0.4,
    };

    expect(statsAreSane(stats)).toBe(false);
  });

  it("rejects silent output", () => {
    const stats: Parameters<typeof statsAreSane>[0] = {
      loudestWindowRms: 0.00001,
      max: 0.00001,
      min: -0.00001,
      probeLength: 9600,
      quietestWindowRms: 0.000005,
      rms: 0.000008,
      tailRms: 0.00001,
    };

    expect(statsAreSane(stats)).toBe(false);
  });
});

describe("statsLookStatic", () => {
  it("accepts structured speech", () => {
    expect(statsLookStatic(probeAudioSamples(makeSpeechSamples()))).toBe(false);
  });

  it("flags flat full-scale noise", () => {
    expect(statsLookStatic(probeAudioSamples(makeStaticSamples()))).toBe(true);
  });

  it("skips judgment on too-short buffers", () => {
    expect(statsLookStatic(probeAudioSamples(new Float32Array(600)))).toBe(
      false
    );
  });
});

describe("statsLookTruncated", () => {
  it("flags sound followed by late silence", () => {
    const stats = probeAudioSamples(makeTruncatedSamples());
    expect(stats.tailRms).toBe(0);
    expect(statsLookTruncated(stats)).toBe(true);
  });

  it("accepts speech that stays audible at the end", () => {
    expect(statsLookTruncated(probeAudioSamples(makeSpeechSamples()))).toBe(
      false
    );
  });

  it("skips judgment on clips shorter than one second", () => {
    const stats: Parameters<typeof statsLookTruncated>[0] = {
      loudestWindowRms: 0.4,
      max: 0.6,
      min: -0.6,
      probeLength: 12_000,
      quietestWindowRms: 0.1,
      rms: 0.3,
      tailRms: 0,
    };

    expect(statsLookTruncated(stats)).toBe(false);
  });
});

describe("audioLooksLikeSpeech", () => {
  it("accepts clean speech and rejects static, corrupted, and truncated output", () => {
    expect(audioLooksLikeSpeech(makeSpeechSamples())).toBe(true);
    expect(audioLooksLikeSpeech(makeStaticSamples())).toBe(false);
    expect(audioLooksLikeSpeech(makeLateCorruptedSamples())).toBe(false);
    expect(audioLooksLikeSpeech(makeTruncatedSamples())).toBe(false);
  });
});
