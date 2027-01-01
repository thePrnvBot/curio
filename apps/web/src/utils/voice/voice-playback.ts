import { logger } from "../logger";

let playbackContext: AudioContext | null = null;
let unlockBound = false;

/** Diagnostic logging for the narration chain (button -> utterance -> audio).
 * Uses the shared logger so it can be disabled in production. */
export function narrationLog(...parts: readonly unknown[]) {
  logger.info("[narration]", ...parts);
}

function isPlaybackRunning(context: AudioContext) {
  return context.state === "running";
}

function getPlaybackContext() {
  if (typeof window === "undefined") {
    return null;
  }

  if (playbackContext === null || playbackContext.state === "closed") {
    // SAFETY: some older browsers expose the AudioContext constructor only under webkitAudioContext.
    const audioWindow: Window &
      typeof globalThis & {
        readonly webkitAudioContext?: typeof AudioContext;
      } = window;

    const ContextConstructor =
      audioWindow.AudioContext ?? audioWindow.webkitAudioContext;

    if (ContextConstructor === undefined) {
      narrationLog("no AudioContext constructor available");

      return null;
    }

    playbackContext = new ContextConstructor();
    narrationLog("audio context created, state:", playbackContext.state);
  }

  return playbackContext;
}

const unlockPlaybackContext = () => {
  const context = getPlaybackContext();

  if (context !== null && context.state === "suspended") {
    narrationLog("unlock gesture: resuming suspended context");
    void (async () => {
      try {
        await context.resume();
        narrationLog("unlock resume settled, state:", context.state);
      } catch (resumeError: unknown) {
        narrationLog("unlock resume failed:", resumeError);
      }
    })();
  }
};

function ensureUnlockBinding() {
  if (unlockBound || typeof window === "undefined") {
    return;
  }

  unlockBound = true;
  window.addEventListener("pointerdown", unlockPlaybackContext);
  window.addEventListener("keydown", unlockPlaybackContext);
}

export interface NarrationChannel {
  /** Speaks one utterance, replacing whatever the channel was speaking.
   * Resolves when the line finishes playing (or is stopped/superseded). */
  play: (cacheKey: string, wav: ArrayBuffer) => Promise<void>;
  /** Silence the channel and invalidate in-flight decodes. */
  stop: () => void;
}

const MAX_DECODED_BUFFERS = 300;
const decodedBuffers = new Map<string, AudioBuffer>();

const FADE_IN_SECONDS = 0.008;
const FADE_OUT_SECONDS = 0.015;

function disconnectAfterFade(source: AudioBufferSourceNode, gain: GainNode) {
  window.setTimeout(
    () => {
      source.disconnect();
      gain.disconnect();
    },
    (FADE_OUT_SECONDS + 0.05) * 1000
  );
}

export function createNarrationChannel() {
  ensureUnlockBinding();
  let epoch = 0;
  let currentSource: AudioBufferSourceNode | null = null;
  let currentGain: GainNode | null = null;

  const stopCurrentSource = () => {
    const source = currentSource;
    const gain = currentGain;
    currentSource = null;
    currentGain = null;

    if (source === null) {
      return;
    }

    narrationLog("stopping current source");
    const context = getPlaybackContext();

    if (gain === null || context === null) {
      try {
        source.stop();
      } catch (error: unknown) {
        console.warn("Failed to stop audio source", error);
      }

      source.disconnect();
      gain?.disconnect();

      return;
    }

    const now = context.currentTime;

    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + FADE_OUT_SECONDS);
      source.stop(now + FADE_OUT_SECONDS);
    } catch {
      try {
        source.stop();
      } catch (error: unknown) {
        console.warn("Failed to stop fading audio source", error);
      }
    }

    disconnectAfterFade(source, gain);
  };

  const channel: NarrationChannel = {
    async play(cacheKey, wav) {
      epoch += 1;
      const playEpoch = epoch;
      stopCurrentSource();
      const context = getPlaybackContext();
      narrationLog(
        "channel play:",
        cacheKey.slice(0, 40),
        `bytes=${wav.byteLength}`,
        `ctx=${context?.state ?? "unavailable"}`,
        `epoch=${playEpoch}`
      );

      if (context === null) {
        narrationLog("channel play aborted: no AudioContext");
        throw new Error("Audio playback is unavailable in this browser");
      }

      if (!isPlaybackRunning(context)) {
        narrationLog("context not running at play; requesting resume");

        try {
          await context.resume();
          narrationLog("play-time resume settled, state:", context.state);
        } catch (resumeError: unknown) {
          narrationLog("play-time resume failed:", resumeError);

          if (epoch !== playEpoch) {
            return;
          }

          throw resumeError instanceof Error
            ? resumeError
            : new Error("Audio playback could not start");
        }

        if (epoch !== playEpoch) {
          narrationLog("superseded while resuming audio");

          return;
        }

        if (!isPlaybackRunning(context)) {
          throw new Error("Audio playback is blocked by the browser");
        }
      }

      await (async () => {
        let buffer = decodedBuffers.get(cacheKey);

        if (buffer === undefined) {
          try {
            narrationLog(
              "decoding wav bytes:",
              wav.byteLength,
              "at ctx rate:",
              context.sampleRate
            );
            // oxlint-disable-next-line unicorn/prefer-spread -- ArrayBuffer has no spread-preserving copy
            const wavCopy = wav.slice(0);
            buffer = await context.decodeAudioData(wavCopy);
            narrationLog(
              "decode ok: duration=",
              Math.round(buffer.duration * 1000),
              "ms, channels=",
              buffer.numberOfChannels,
              "rate=",
              buffer.sampleRate
            );
          } catch (decodeError: unknown) {
            narrationLog("decode FAILED:", decodeError);

            if (epoch !== playEpoch) {
              return;
            }

            throw decodeError instanceof Error
              ? decodeError
              : new Error("Could not decode narration audio");
          }

          decodedBuffers.set(cacheKey, buffer);

          while (decodedBuffers.size > MAX_DECODED_BUFFERS) {
            const oldestKey = decodedBuffers.keys().next().value;

            if (oldestKey === undefined) {
              break;
            }

            decodedBuffers.delete(oldestKey);
          }
        } else {
          decodedBuffers.delete(cacheKey);
          decodedBuffers.set(cacheKey, buffer);
          narrationLog("decode cache hit:", cacheKey.slice(0, 40));
        }

        if (epoch !== playEpoch) {
          narrationLog("decode finished but superseded (epoch mismatch)");

          return;
        }

        const source = context.createBufferSource();
        source.buffer = buffer;
        const gain = context.createGain();
        const startedAt = context.currentTime;
        gain.gain.setValueAtTime(0, startedAt);
        gain.gain.linearRampToValueAtTime(1, startedAt + FADE_IN_SECONDS);
        source.connect(gain);
        gain.connect(context.destination);
        currentSource = source;
        currentGain = gain;
        // oxlint-disable-next-line promise/avoid-new
        await new Promise<void>((resolve, reject) => {
          source.addEventListener("ended", () => {
            narrationLog("source ended:", cacheKey.slice(0, 40));

            if (currentSource === source) {
              currentSource = null;
              currentGain = null;
            }

            source.disconnect();
            gain.disconnect();
            resolve();
          });

          try {
            source.start(startedAt);
          } catch (startError: unknown) {
            if (currentSource === source) {
              currentSource = null;
              currentGain = null;
            }

            source.disconnect();
            gain.disconnect();
            reject(
              startError instanceof Error
                ? startError
                : new Error("Audio playback could not start")
            );

            return;
          }

          narrationLog(
            "source started, ctx.currentTime=",
            Math.round(context.currentTime * 100) / 100,
            "state=",
            context.state
          );
        });

        if (currentSource === source) {
          currentSource = null;
          currentGain = null;
        }
      })();
    },
    stop() {
      epoch += 1;
      narrationLog("channel stop (epoch", epoch, ")");
      stopCurrentSource();
    },
  };

  return channel;
}
