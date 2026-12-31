import { Data } from "effect";

import { describeCause } from "./cause-description";

export class ModelUsageOperationFailed extends Data.TaggedError(
  "ModelUsageOperationFailed"
)<{
  readonly operation: string;
  readonly cause: unknown;
}> {
  override get message() {
    return `Model usage operation "${this.operation}" failed: ${describeCause(
      this.cause
    )}`;
  }
}
