import { Data } from "effect";

export class DdgBlocked extends Data.TaggedError("DdgBlocked")<{
  readonly query: string;
}> {
  override get message() {
    return `DuckDuckGo served an anti-bot page for "${this.query}"`;
  }
}
