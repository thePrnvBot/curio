/**
 * Narration playback through the Web Audio API.
 *
 * The first implementation played each line with `new Audio(...).play()`.
 * Browser autoplay policies reject that call outside a user gesture — Safari
 * requires it in the gesture's call stack, and a page loaded directly into a
 * lesson has no gesture at all — and the rejection was swallowed, so the
 * "N/M lines generated" counter kept counting while not a single line was
 * audible. An AudioContext unlocked by any earlier pointer/key interaction
 * (the same mechanism the interaction cues rely on) keeps its permission for
 * the page lifetime, so narration plays whenever the learner has touched the
 * page at all.
 */

import { logger } from "../logger";

let playbackContext: AudioContext | null = null;
let unlockBound = false;

/** Diagnostic logging for the narration chain (button -> utterance -> audio).
 * Uses the shared logger so it can be disabled in production. */
export function narrationLog(...parts: readonly unknown[]): void {
  logger.info("[narration]", ...parts);
}

function getPlaybackContext(): AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }
  if (playbackContext === null) {
    const ContextConstructor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (ContextConstructor === undefined) {
      narrationLog("no AudioContext constructor available");
      return null;
    }
    playbackContext = new ContextConstructor();
    narrationLog("audio context created, state:", playbackContext.state);
  }
  return playbackContext;
}

const unlockPlaybackContext = (): void => {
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

/** Resume the context on the first interaction; bound once per page. */
function ensureUnlockBinding(): void {
  if (unlockBound || typeof window === "undefined") {
    return;
  }
  unlockBound = true;
  window.addEventListener("pointerdown", unlockPlaybackContext, {
    passive: true,
  });
  window.addEventListener("keydown", unlockPlaybackContext, { passive: true });
}

export interface NarrationChannel {
  /** Speaks one utterance, replacing whatever the channel was speaking.
   * Resolves when the line finishes playing (or is stopped/superseded). */
  play: (cacheKey: string, wav: ArrayBuffer) => Promise<void>;
  /** Silence the channel and invalidate in-flight decodes. */
  stop: () => void;
}

/** Decoded audio per utterance cache key, so revisits skip re-decoding. */
const MAX_DECODED_BUFFERS = 300;
const decodedBuffers = new Map<string, AudioBuffer>();

/** Short gain ramps stop the click a buffer produces when it starts or stops at
 * full amplitude (Effect Institute fades with a gain node for the same reason).
 * Both stay under 20ms so a line still feels immediate. */
const FADE_IN_SECONDS = 0.008;
const FADE_OUT_SECONDS = 0.015;

/** Detaches a faded-out node graph once its scheduled stop has run. */
function disconnectAfterFade(
  source: AudioBufferSourceNode,
  gain: GainNode
): void {
  window.setTimeout(
    () => {
      source.disconnect();
      gain.disconnect();
    },
    (FADE_OUT_SECONDS + 0.05) * 1000
  );
}

export function createNarrationChannel(): NarrationChannel {
  ensureUnlockBinding();
  let epoch = 0;
  let currentSource: AudioBufferSourceNode | null = null;
  let currentGain: GainNode | null = null;

  const stopCurrentSource = (): void => {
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
      } catch {
        // Already stopped; stopping twice throws.
      }
      source.disconnect();
      gain?.disconnect();
      return;
    }
    // Ramp out, then let the scheduled stop end the source.
    const now = context.currentTime;
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + FADE_OUT_SECONDS);
      source.stop(now + FADE_OUT_SECONDS);
    } catch {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
    }
    disconnectAfterFade(source, gain);
  };

  return {
    play(cacheKey, wav) {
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
        return Promise.resolve();
      }
      if (context.state === "suspended") {
        narrationLog("context suspended at play; requesting resume");
        void (async () => {
          try {
            await context.resume();
            narrationLog("play-time resume settled, state:", context.state);
          } catch (resumeError: unknown) {
            narrationLog("play-time resume failed:", resumeError);
          }
        })();
      }
      return (async () => {
        let buffer = decodedBuffers.get(cacheKey);
        if (buffer === undefined) {
          try {
            narrationLog(
              "decoding wav bytes:",
              wav.byteLength,
              "at ctx rate:",
              context.sampleRate
            );
            // decodeAudioData detaches the buffer it is given; hand it a
            // direct buffer copy so the caller's (cache-backed) source stays
            // intact without routing through a Blob round-trip.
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
            return;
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
          // Refresh recency so replaying an earlier line keeps it warm.
          decodedBuffers.delete(cacheKey);
          decodedBuffers.set(cacheKey, buffer);
          narrationLog("decode cache hit:", cacheKey.slice(0, 40));
        }
        if (epoch !== playEpoch) {
          // A newer line (or stop) superseded this one while decoding.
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
        // Resolves when the line finishes naturally, or when stop()/a newer
        // line kills the source (stop() fires the ended event).
        // oxlint-disable-next-line promise/avoid-new
        await new Promise<void>((resolve) => {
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
          source.start(startedAt);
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
}
