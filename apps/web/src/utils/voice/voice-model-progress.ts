import { z } from "zod";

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

function progressPercentFromEvent(event: ModelProgressEvent) {
  const parsedProgress = z.number().safeParse(event.progress);

  if (!parsedProgress.success || !Number.isFinite(parsedProgress.data)) {
    return 0;
  }

  const percent =
    parsedProgress.data <= 1 ? parsedProgress.data * 100 : parsedProgress.data;

  return Math.min(100, Math.max(0, percent));
}

export class ModelLoadProgressTracker {
  private readonly files = new Map<string, FileTransfer>();
  private lastPercent = -1;

  reset() {
    this.files.clear();
    this.lastPercent = -1;
  }

  /** Returns a new integer percent (0..99), or null when nothing changed. */
  report(event: ModelProgressEvent) {
    const key = event.file ?? "model";

    if (event.status === "progress") {
      const parsedLoaded = z.number().safeParse(event.loaded);
      const parsedTotal = z.number().safeParse(event.total);

      if (
        parsedLoaded.success &&
        parsedTotal.success &&
        parsedTotal.data > 0 &&
        Number.isFinite(parsedLoaded.data)
      ) {
        this.files.set(key, {
          loaded: Math.min(Math.max(parsedLoaded.data, 0), parsedTotal.data),
          total: parsedTotal.data,
        });
      } else {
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
