import { describe, expect, it } from "vitest";

import { RUN_TAIL_CAP_SIGNAL, isRunTailCapSignal } from "./chat-stream-signals";

describe("isRunTailCapSignal", () => {
  it("matches the raw signal", () => {
    expect(isRunTailCapSignal(RUN_TAIL_CAP_SIGNAL)).toBe(true);
  });

  it("matches the signal wrapped by SDK error prefixes", () => {
    expect(isRunTailCapSignal(`Invalid chunk: ${RUN_TAIL_CAP_SIGNAL}`)).toBe(
      true
    );
  });

  it("rejects human error copy", () => {
    expect(isRunTailCapSignal("Stopped tailing the agent run")).toBe(false);
    expect(isRunTailCapSignal("The Director hit a snag.")).toBe(false);
    expect(isRunTailCapSignal("")).toBe(false);
  });
});
