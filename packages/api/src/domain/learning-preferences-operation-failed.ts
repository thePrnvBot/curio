import { Data } from "effect";

import { describeCause } from "./cause-description";

export class LearningPreferencesOperationFailed extends Data.TaggedError(
  "LearningPreferencesOperationFailed"
)<{
  readonly operation: string;
  readonly cause: unknown;
}> {
  override get message() {
    return `Learning preferences operation "${this.operation}" failed: ${describeCause(
      this.cause
    )}`;
  }
}
