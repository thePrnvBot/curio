const WINDOW_COUNT = 10;

/** Windowed amplitude structure: speech swings, static does not. */
export interface AudioProbeStats {
  readonly min: number;
  readonly max: number;
  /** Overall RMS across the probe window. */
  readonly rms: number;
  /** Highest single-window RMS. */
  readonly loudestWindowRms: number;
  /** Lowest single-window RMS. */
  readonly quietestWindowRms: number;
  /** RMS of the final quarter of the clip, used to catch late silence. */
  readonly tailRms: number;
  readonly probeLength: number;
}

/** True when values look like a broken device/dtype run (NaN, saturated). */
export function statsAreSane(stats: AudioProbeStats) {
  if (
    !Number.isFinite(stats.min) ||
    !Number.isFinite(stats.max) ||
    !Number.isFinite(stats.rms)
  ) {
    return false;
  }

  const peakAmplitude = Math.max(Math.abs(stats.min), Math.abs(stats.max));

  if (peakAmplitude > 1.5) {
    return false;
  }

  if (stats.rms < 0.0001) {
    return false;
  }

  return true;
}

/** True when window energy looks flat - dense noise, not structured speech. */
export function statsLookStatic(stats: AudioProbeStats) {
  if (stats.probeLength < WINDOW_COUNT * 64) {
    return false;
  }

  const loudest = Math.max(stats.loudestWindowRms, 1e-6);
  const quietest = Math.max(stats.quietestWindowRms, 0);

  if (quietest / loudest > 0.65 && stats.rms > 0.02) {
    return true;
  }

  return false;
}

/** True when a clip long enough to judge ends in silence after sound. */
export function statsLookTruncated(stats: AudioProbeStats) {
  if (stats.probeLength < 24_000) {
    return false;
  }

  return stats.rms > 0.005 && stats.tailRms < 0.0005;
}

export function probeAudioSamples(samples: Float32Array) {
  const probeLength = samples.length;

  if (probeLength === 0) {
    return {
      min: 0,
      max: 0,
      rms: 0,
      loudestWindowRms: 0,
      quietestWindowRms: 0,
      tailRms: 0,
      probeLength: 0,
    };
  }

  const windowSize = Math.max(1, Math.floor(probeLength / WINDOW_COUNT));
  const tailStart = Math.floor(probeLength * 0.75);
  const tailLength = Math.max(probeLength - tailStart, 1);

  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let squaredSum = 0;
  let tailSquaredSum = 0;

  let loudestWindowRms = 0;
  let quietestWindowRms = Number.POSITIVE_INFINITY;

  let windowSpreadSum = 0;
  let columnIndex = 0;

  for (let sampleIndex = 0; sampleIndex < probeLength; sampleIndex += 1) {
    const value = samples[sampleIndex] ?? 0;

    if (value < min) {
      min = value;
    }

    if (value > max) {
      max = value;
    }

    const squared = value * value;
    squaredSum += squared;

    if (sampleIndex >= tailStart) {
      tailSquaredSum += squared;
    }

    windowSpreadSum += squared;
    columnIndex += 1;

    if (columnIndex === windowSize || sampleIndex === probeLength - 1) {
      const windowRms = Math.sqrt(windowSpreadSum / columnIndex);

      if (windowRms > loudestWindowRms) {
        loudestWindowRms = windowRms;
      }

      if (windowRms < quietestWindowRms) {
        quietestWindowRms = windowRms;
      }

      windowSpreadSum = 0;
      columnIndex = 0;
    }
  }

  return {
    min,
    max,
    rms: Math.sqrt(squaredSum / probeLength),
    loudestWindowRms,
    quietestWindowRms,
    tailRms: Math.sqrt(tailSquaredSum / tailLength),
    probeLength,
  };
}

export interface SpeechProbeResult {
  readonly looksLikeSpeech: boolean;
  readonly stats: AudioProbeStats;
}

/**
 * Single-pass probe used by the worker: the WebGPU gate and the diagnostic
 * log both need the same full-clip stats, so they share one scan of the samples.
 */
export function inspectAudioSamples(samples: Float32Array) {
  const stats = probeAudioSamples(samples);

  return {
    looksLikeSpeech:
      statsAreSane(stats) &&
      !statsLookStatic(stats) &&
      !statsLookTruncated(stats),
    stats,
  };
}

/**
 * Decision used by the worker: keep the engine only when the samples look
 * like real speech. Called after every synthesis on a non-WASM device.
 */
export function audioLooksLikeSpeech(samples: Float32Array) {
  return inspectAudioSamples(samples).looksLikeSpeech;
}
