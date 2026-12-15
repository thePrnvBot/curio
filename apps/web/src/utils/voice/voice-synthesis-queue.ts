/**
 * Serializes synthesis work inside the worker with foreground priority.
 *
 * ONNX sessions (especially WebGPU) are not meant to run overlapping
 * `generate()` calls: they share one model execution context and interleaving
 * requests causes thrash and dropped throughput. The worker therefore runs one
 * request at a time, but a queued background prefetch yields to a line the
 * learner is waiting to hear. Running inference cannot be preempted, so the
 * priority only reorders what has not started yet.
 */

export type VoiceRequestPriority = "foreground" | "background";

export interface QueuedVoiceTask {
  readonly priority: VoiceRequestPriority;
  readonly run: () => Promise<void>;
}

export class VoiceTaskQueue {
  private readonly foreground: QueuedVoiceTask[] = [];
  private readonly background: QueuedVoiceTask[] = [];
  private draining = false;

  enqueue(priority: VoiceRequestPriority, run: () => Promise<void>): void {
    const queue = priority === "foreground" ? this.foreground : this.background;
    queue.push({ priority, run });
    void this.drain();
  }

  /** Visible for tests: requests still waiting to start. */
  get pendingCount(): number {
    return this.foreground.length + this.background.length;
  }

  private nextTask(): QueuedVoiceTask | undefined {
    return this.foreground.shift() ?? this.background.shift();
  }

  private async drain(): Promise<void> {
    if (this.draining) {
      return;
    }
    this.draining = true;
    try {
      let task = this.nextTask();
      while (task !== undefined) {
        try {
          // oxlint-disable-next-line no-await-in-loop -- the queue processes tasks strictly one at a time
          await task.run();
        } catch {
          // Each task owns its error response; a failed task must not wedge
          // the queue for the next request.
        }
        task = this.nextTask();
      }
    } finally {
      this.draining = false;
    }
  }
}
