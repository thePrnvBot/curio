import { useEffect, useState } from "react";

function prefersReducedMotion() {
  if (typeof window === "undefined") {
    return false;
  }

  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Course progress bar that always animates from zero to its value on mount
 * (instead of painting the destination width immediately or sliding down
 * from full when a remount lands), and keeps gliding on later updates.
 * Respects `prefers-reduced-motion`.
 */
export function ProgressFromZero({
  className,
  label = "Progress",
  percent,
}: {
  /** 0-100 target value; the bar animates up to it. */
  percent: number;
  /** Track classes; include height/rounding/background. */
  className: string;
  /** Accessible name announced with the numeric value. */
  label?: string;
}) {
  const [hasMounted, setHasMounted] = useState(() => prefersReducedMotion());

  useEffect(() => {
    let frame: number | undefined;

    if (!prefersReducedMotion()) {
      frame = requestAnimationFrame(() => {
        setHasMounted(true);
      });
    }

    return () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  }, []);

  const safePercent = Number.isFinite(percent) ? percent : 0;
  const clampedPercent = Math.max(0, Math.min(100, Math.round(safePercent)));
  const renderedPercent = hasMounted ? clampedPercent : 0;

  return (
    <progress
      aria-label={label}
      className={`bg-muted [&::-moz-progress-bar]:bg-brand [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-brand overflow-hidden rounded-full [&::-moz-progress-bar]:min-w-0.5 [&::-moz-progress-bar]:rounded-full motion-reduce:[&::-moz-progress-bar]:transition-none [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:min-w-0.5 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:transition [&::-webkit-progress-value]:duration-700 [&::-webkit-progress-value]:ease-out motion-reduce:[&::-webkit-progress-value]:transition-none ${className}`}
      max={100}
      value={renderedPercent}
    />
  );
}
