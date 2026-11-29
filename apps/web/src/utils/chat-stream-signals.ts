/**
 * Control-channel strings shared between the server's durable replay tail
 * (durable-chat.ts) and the client chat runtime (chat-runtime.ts, chat.tsx).
 * They ride inside a UI message stream's `errorText` — the only channel a
 * replay has for control information — and are never shown to the learner
 * verbatim.
 */

/**
 * The resume tail hit its open-connection cap while the run is still live.
 * The client reconnects silently on a short delay instead of surfacing an
 * error; a fresh request rebuilds the tail from committed chunks.
 */
export const RUN_TAIL_CAP_SIGNAL = "curio:run-tail-capped";

/**
 * True when a stream error text is the tail-cap reconnect signal rather
 * than a failure the learner must act on. Matched with `includes` so SDK
 * error wrapping around the message cannot break the contract.
 */
export function isRunTailCapSignal(errorText: string): boolean {
  return errorText.includes(RUN_TAIL_CAP_SIGNAL);
}
