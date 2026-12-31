import { Data } from "effect";

export class LessonVideoLookupFailed extends Data.TaggedError(
  "LessonVideoLookupFailed"
)<{
  readonly cause: unknown;
  readonly url: string;
}> {
  override get message() {
    const detail =
      this.cause instanceof Error ? this.cause.message : String(this.cause);

    return `Video verification failed for ${this.url}: ${detail}`;
  }
}
