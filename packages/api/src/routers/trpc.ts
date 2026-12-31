import { initTRPC, TRPCError } from "@trpc/server";
import { Effect } from "effect";

import type { CurioRuntime, CurioServices } from "../composition/runtime";
import type { Context } from "../context";
import type { SlidingWindowRateLimitDecision } from "../infrastructure/rate-limiter";

/**
 * The ONE tRPC builder for the package — the package used to instantiate
 * this twice (root `index.ts` and `routers/index.ts`), relying on tRPC v11
 * structural compatibility to compile.
 */
export const t = initTRPC.context<Context>().create();

export const { router } = t;

export const publicProcedure = t.procedure;

/** Fails the program with a 404 so the store's lookup failures surface as "not found" instead of generic 500. */
export const respondNotFound = (domainError: Error) =>
  Effect.fail(
    new TRPCError({
      cause: domainError,
      code: "NOT_FOUND",
      message: domainError.message,
    })
  );

/** Fails the program with a 400 for invalid client input or configuration. */
export const respondBadRequest = (domainError: Error) =>
  Effect.fail(
    new TRPCError({
      cause: domainError,
      code: "BAD_REQUEST",
      message: domainError.message,
    })
  );

export const INTERNAL_ERROR_MESSAGE =
  "Something went wrong while processing your request. Please try again.";

/** Logs the full domain failure but exposes only stable client copy. Driver,
 * provider and SQL messages stay out of the wire response. */
export const respondInternalError = (domainError: Error) =>
  Effect.gen(function* internalErrorResponse() {
    yield* Effect.logError("Internal request failed", domainError);

    return yield* Effect.fail(
      new TRPCError({
        cause: domainError,
        code: "INTERNAL_SERVER_ERROR",
        message: INTERNAL_ERROR_MESSAGE,
      })
    );
  });

/**
 * Throws the 429 answer for a denied rate-limit decision. Mutating
 * procedures call this before doing any work, so a denied request costs
 * nothing beyond the window bookkeeping.
 */
export function enforceRateLimit(decision: SlidingWindowRateLimitDecision) {
  if (decision.allowed) {
    return;
  }

  const seconds = decision.retryAfterSeconds;
  throw new TRPCError({
    code: "TOO_MANY_REQUESTS",
    message: `Too many requests — try again in ${seconds} second${
      seconds === 1 ? "" : "s"
    }.`,
  });
}

/**
 * Runs a router effect on the shared Curio runtime. Routers use this instead
 * of repeating `runtime.runPromise(Effect.gen(...))` in every procedure.
 */
export function createEffectRunner(runtime: CurioRuntime) {
  return async <A, E>(effect: Effect.Effect<A, E, CurioServices>) =>
    await runtime.runPromise(effect);
}
