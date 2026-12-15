import { describe, expect, it } from "vitest";

import {
  MIN_TRACKED_FILE_BYTES,
  ModelLoadProgressTracker,
} from "./voice-model-progress";

describe("ModelLoadProgressTracker", () => {
  it("ignores tiny metadata files so progress does not flash 100% early", () => {
    const tracker = new ModelLoadProgressTracker();

    expect(
      tracker.report({
        file: "config.json",
        loaded: 100,
        status: "progress",
        total: 100,
      })
    ).toBeNull();
    expect(
      tracker.report({ file: "config.json", status: "done" })
    ).toBeNull();
  });

  it("tracks byte progress of the model payload", () => {
    const tracker = new ModelLoadProgressTracker();
    const total = 80_000_000;

    expect(
      tracker.report({
        file: "onnx/model_q8.onnx",
        loaded: total / 2,
        progress: 50,
        status: "progress",
        total,
      })
    ).toBe(50);
    // Same rounded percent is not re-emitted.
    expect(
      tracker.report({
        file: "onnx/model_q8.onnx",
        loaded: total / 2 + 1000,
        progress: 50.001,
        status: "progress",
        total,
      })
    ).toBeNull();
  });

  it("caps in-flight progress at 99% until the engine is ready", () => {
    const tracker = new ModelLoadProgressTracker();
    const total = 10 * MIN_TRACKED_FILE_BYTES;

    expect(
      tracker.report({
        file: "model.onnx",
        loaded: total,
        progress: 100,
        status: "progress",
        total,
      })
    ).toBe(99);
  });

  it("completes a file on the done callback", () => {
    const tracker = new ModelLoadProgressTracker();
    const total = 10 * MIN_TRACKED_FILE_BYTES;
    tracker.report({
      file: "model.onnx",
      loaded: total * 0.4,
      status: "progress",
      total,
    });

    expect(tracker.report({ file: "model.onnx", status: "done" })).toBe(99);
  });

  it("aggregates multiple payload files (sharded weights)", () => {
    const tracker = new ModelLoadProgressTracker();
    const shard = 5 * MIN_TRACKED_FILE_BYTES;
    tracker.report({
      file: "shard-1",
      loaded: shard,
      status: "progress",
      total: shard,
    });
    expect(
      tracker.report({
        file: "shard-2",
        loaded: shard / 2,
        status: "progress",
        total: shard,
      })
    ).toBe(75);
  });

  it("supports fallback percentage-only callbacks and resets per plan", () => {
    const tracker = new ModelLoadProgressTracker();
    expect(
      tracker.report({ file: "weights", progress: 40, status: "progress" })
    ).toBe(40);
    tracker.reset();
    expect(
      tracker.report({ file: "weights", progress: 20, status: "progress" })
    ).toBe(20);
  });
});
