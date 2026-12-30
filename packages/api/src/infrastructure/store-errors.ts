import { Effect } from "effect";

/** Constructor shape shared by every store's operation-failed error. */
export type OperationErrorConstructor<Failure extends Error = Error> =
  new (args: {
    readonly cause: unknown;
    readonly operation: string;
  }) => Failure;

/**
 * The ONE storage error wrapper.
 *
 * Storage effects fail in two shapes: domain failures the routers translate
 * into 404/409 answers (`ChatNotFound`, `ChatRunInFlight`, ...), and
 * unexpected causes that become the store's operation-failed error with the
 * operation name for the log.
 *
 * The per-store helpers this replaces used `Effect.mapError`, which
 * flattened every failure — including "this id belongs to someone else" and
 * "a run is already in flight" — into a generic operation failure, so
 * routers answered 500 where the contract promised 404 or 409. Failures
 * matching `isPreservedFailure` keep their tag; everything else is wrapped.
 */
export function withStoreError<
  Failure extends Error,
  Preserved extends Error = never,
>({
  errorConstructor,
  isPreservedFailure,
  operation,
}: {
  readonly errorConstructor: OperationErrorConstructor<Failure>;
  /** Type guard for domain failures that must pass through unwrapped. */
  readonly isPreservedFailure?: (cause: unknown) => cause is Preserved;
  readonly operation: string;
}) {
  const preserves =
    isPreservedFailure ?? ((_cause: unknown): _cause is never => false);
  return <Success>(
    effect: Effect.Effect<Success, unknown, never>
  ): Effect.Effect<Success, Failure | Preserved, never> =>
    effect.pipe(
      Effect.catchIf(
        preserves,
        (preserved) => Effect.fail(preserved),
        (otherCause) =>
          Effect.fail(
            new errorConstructor({
              cause: otherCause,
              operation,
            })
          )
      )
    );
}
