import { describe, expect, it } from "vitest";

import { VoiceTaskQueue } from "./voice-synthesis-queue";

function flush(): Promise<void> {
  // oxlint-disable-next-line promise/avoid-new
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe("VoiceTaskQueue", () => {
  it("runs one task at a time", async () => {
    const queue = new VoiceTaskQueue();
    const started: string[] = [];
    const firstGate = Promise.withResolvers<undefined>();

    queue.enqueue("background", async () => {
      started.push("first:start");
      await firstGate.promise;
      started.push("first:end");
    });
    queue.enqueue("background", () => {
      started.push("second");
      return Promise.resolve();
    });

    await flush();
    expect(started).toEqual(["first:start"]);
    firstGate.resolve(undefined);
    await flush();
    expect(started).toEqual(["first:start", "first:end", "second"]);
  });

  it("lets foreground work jump ahead of queued background work", async () => {
    const queue = new VoiceTaskQueue();
    const order: string[] = [];
    const gate = Promise.withResolvers<undefined>();

    queue.enqueue("background", async () => {
      order.push("running-background");
      await gate.promise;
    });
    queue.enqueue("background", () => {
      order.push("queued-background");
      return Promise.resolve();
    });
    queue.enqueue("foreground", () => {
      order.push("queued-foreground");
      return Promise.resolve();
    });

    gate.resolve(undefined);
    await flush();
    expect(order).toEqual([
      "running-background",
      "queued-foreground",
      "queued-background",
    ]);
  });

  it("keeps draining after a failing task", async () => {
    const queue = new VoiceTaskQueue();
    const order: string[] = [];

    queue.enqueue("foreground", () => Promise.reject(new Error("boom")));
    queue.enqueue("foreground", () => {
      order.push("after");
      return Promise.resolve();
    });

    await flush();
    expect(order).toEqual(["after"]);
  });
});
