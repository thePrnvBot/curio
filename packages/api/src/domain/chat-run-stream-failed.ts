import { Data } from "effect";

export class ChatRunStreamFailed extends Data.TaggedError(
  "ChatRunStreamFailed"
)<{
  readonly cause: unknown;
}> {}
