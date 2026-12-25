import type { Variants } from "motion/react";

/** Effect-Institute-style stage transitions for prose and for the wrapper that
 * swaps a code stage for a prose stage. */
export const stageVariants: Variants = {
  enter: (direction: number) => ({
    opacity: 0,
    y: 26 * direction,
    filter: "blur(6px)",
  }),
  center: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { duration: 0.34, ease: [0.22, 1, 0.36, 1] },
  },
  exit: (direction: number) => ({
    opacity: 0,
    y: -20 * direction,
    filter: "blur(4px)",
    transition: { duration: 0.22, ease: [0.4, 0, 1, 1] },
  }),
};

/** Reduced motion: crossfade only, no travel. */
export const reducedStageVariants: Variants = {
  enter: { opacity: 0 },
  center: { opacity: 1, transition: { duration: 0.15 } },
  exit: { opacity: 0, transition: { duration: 0.1 } },
};
