/** The tRPC context is intentionally empty: every dependency is resolved
 * through the Effect runtime, never passed through request context. */
export type Context = Record<string, never>;
