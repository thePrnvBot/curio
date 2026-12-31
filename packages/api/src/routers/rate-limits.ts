import { createSlidingWindowLimiter } from "../infrastructure/rate-limiter";

const MUTATION_WINDOW_MS = 60_000;
const DEFAULT_MUTATION_LIMIT = 30;

/** One mutation-window factory so every router uses the same bucket shape. */
export function createMutationLimiter(limit = DEFAULT_MUTATION_LIMIT) {
  return createSlidingWindowLimiter({
    limit,
    windowMs: MUTATION_WINDOW_MS,
  });
}
