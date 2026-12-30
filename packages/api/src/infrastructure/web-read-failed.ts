import { Data } from "effect";

export class WebReadFailed extends Data.TaggedError("WebReadFailed")<{
  readonly readFailureMessage: string;
}> {
  override get message() {
    return this.readFailureMessage;
  }
}
