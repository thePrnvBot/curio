/**
 * Collapses transformers.js per-file download callbacks into one aggregated
 * model-load percentage.
 *
 * transformers.js reports `progress` separately for every fetched file, so a
 * naive listener restarts the UI bar at 0% for each config/tokenizer/weights
 * file. The actual model graph is one large file (tens to hundreds of MB),
 * while metadata files are tiny; weighting only payload-sized files by bytes
 * keeps the number tied to real transfer work and avoids the bogus 100% flash
 * after config.json finishes. Progress is capped at 99 until the engine
 * reports ready.
 */

export interface ModelProgressEvent {
  readonly file?: string;
  readonly loaded?: number;
  readonly progress?: number;
  readonly status?: string;
  readonly total?: number;
}

/** Metadata files under this size complete almost instantly and would make
 * the progress bar jump; only real payload transfers drive the percentage. */
export const MIN_TRACKED_FILE_BYTES = 1_000_000;

interface FileTransfer {
  loaded: number;
  total: number;
}

function progressPercentFromEvent(event: ModelProgressEvent): number {
  if (typeof event.progress !== "number" || !Number.isFinite(event.progress)) {
    return 0;
  }
  // transformers.js emits 0..100; tolerate 0..1 fractions from older builds.
  const percent = event.progress <= 1 ? event.progress * 100 : event.progress;
  return Math.min(100, Math.max(0, percent));
}

export class ModelLoadProgressTracker {
  private readonly files = new Map<string, FileTransfer>();
  private lastPercent = -1;

  reset(): void {
    this.files.clear();
    this.lastPercent = -1;
  }

  /** Returns a new integer percent (0..99), or null when nothing changed. */
  report(event: ModelProgressEvent): number | null {
    const key = event.file ?? "model";
    if (event.status === "progress") {
      if (
        typeof event.loaded === "number" &&
        typeof event.total === "number" &&
        event.total > 0 &&
        Number.isFinite(event.loaded)
      ) {
        this.files.set(key, {
          loaded: Math.min(Math.max(event.loaded, 0), event.total),
          total: event.total,
        });
      } else {
        // Fallback for callbacks that only expose a percentage: model it as a
        // payload-sized file so the UI still advances.
        const fraction = progressPercentFromEvent(event) / 100;
        this.files.set(key, {
          loaded: fraction * MIN_TRACKED_FILE_BYTES,
          total: MIN_TRACKED_FILE_BYTES,
        });
      }
    } else if (event.status === "done") {
      const existing = this.files.get(key);
      if (existing === undefined) {
        return null;
      }
      this.files.set(key, { loaded: existing.total, total: existing.total });
    } else {
      return null;
    }

    let loaded = 0;
    let total = 0;
    for (const file of this.files.values()) {
      if (file.total < MIN_TRACKED_FILE_BYTES) {
        continue;
      }
      loaded += file.loaded;
      total += file.total;
    }
    if (total === 0) {
      return null;
    }
    const percent = Math.min(99, Math.floor((loaded / total) * 100));
    if (percent === this.lastPercent) {
      return null;
    }
    this.lastPercent = percent;
    return percent;
  }
}
