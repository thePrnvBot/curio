/**
 * Serializes synthesis work inside the worker.
 *
 * ONNX sessions (especially WebGPU) are not meant to run overlapping
 * `generate()` calls: they share one model execution context and interleaving
 * requests causes thrash and dropped throughput.
 */
export class VoiceTaskQueue {
  private readonly tasks: (() => Promise<void>)[] = [];
  private draining = false;

  enqueue(run: () => Promise<void>) {
    this.tasks.push(run);
    void this.drain();
  }

  private nextTask() {
    return this.tasks.shift();
  }

  private async drain() {
    if (this.draining) {
      return;
    }

    this.draining = true;

    try {
      let task = this.nextTask();

      while (task !== undefined) {
        try {
          // oxlint-disable-next-line no-await-in-loop -- the queue processes tasks strictly one at a time
          await task();
        } catch (error: unknown) {
          console.warn("Voice synthesis task failed", error);
        }

        task = this.nextTask();
      }
    } finally {
      this.draining = false;
    }
  }
}
