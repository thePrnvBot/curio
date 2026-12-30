import { Data } from "effect";

export class BadgeNotFound extends Data.TaggedError("BadgeNotFound")<{
  readonly badgeId: string;
}> {
  override get message() {
    return `Badge ${this.badgeId} was not found`;
  }
}
