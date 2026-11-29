// oxlint-disable eslint/max-classes-per-file -- test doubles for the wrapper, colocated on purpose
import { Data, Effect, Predicate } from "effect";
import { describe, expect, it } from "vitest";

import { withStoreError } from "./store-errors";

class TestOperationFailed extends Data.TaggedError("TestOperationFailed")<{
  readonly cause: unknown;
  readonly operation: string;
}> {}

class TestLookupFailed extends Data.TaggedError("TestLookupFailed")<{
  readonly id: string;
}> {}

const isTestLookupFailed = (cause: unknown): cause is TestLookupFailed =>
  Predicate.isTagged(cause, "TestLookupFailed");

const withWrappedError = (operation: string) =>
  withStoreError({
    errorConstructor: TestOperationFailed,
    operation,
  });

const withPreservingWrapper = (operation: string) =>
  withStoreError({
    errorConstructor: TestOperationFailed,
    isPreservedFailure: isTestLookupFailed,
    operation,
  });

describe("withStoreError", () => {
  it("wraps unexpected failures with the operation name", async () => {
    const outcome = await Effect.runPromise(
      Effect.result(
        withWrappedError("fetchThing")(
          Effect.fail(new Error("connection refused"))
        )
      )
    );

    expect(outcome._tag).toBe("Failure");
    if (outcome._tag === "Failure") {
      expect(outcome.failure).toBeInstanceOf(TestOperationFailed);
      expect(outcome.failure.operation).toBe("fetchThing");
      expect(outcome.failure.cause).toBeInstanceOf(Error);
    }
  });

  it("preserves lookup failures matching the guard", async () => {
    const lookupFailure = new TestLookupFailed({ id: "thing-1" });
    const outcome = await Effect.runPromise(
      Effect.result(
        withPreservingWrapper("fetchThing")(Effect.fail(lookupFailure))
      )
    );

    expect(outcome._tag).toBe("Failure");
    if (outcome._tag === "Failure") {
      expect(outcome.failure).toBe(lookupFailure);
      expect(outcome.failure._tag).toBe("TestLookupFailed");
    }
  });

  it("still wraps non-lookup failures when a guard is configured", async () => {
    const outcome = await Effect.runPromise(
      Effect.result(
        withPreservingWrapper("fetchThing")(Effect.fail("raw cause"))
      )
    );

    expect(outcome._tag).toBe("Failure");
    if (outcome._tag === "Failure") {
      expect(outcome.failure._tag).toBe("TestOperationFailed");
      expect(outcome.failure.cause).toBe("raw cause");
    }
  });

  it("passes success values through untouched", async () => {
    const value = await Effect.runPromise(
      withWrappedError("fetchThing")(Effect.succeed(42))
    );

    expect(value).toBe(42);
  });

  it("lets defects pass through instead of wrapping them", async () => {
    await expect(
      Effect.runPromise(withWrappedError("fetchThing")(Effect.die("boom")))
    ).rejects.toThrow();
  });
});
