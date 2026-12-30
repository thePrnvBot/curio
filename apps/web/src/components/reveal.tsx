import { cn } from "@curio/ui/lib/utils";
import type { CSSProperties, ReactNode } from "react";

interface RevealStyle extends CSSProperties {
  readonly "--reveal-delay": string;
}

/**
 * Zero-JS entrance wrapper for the landing page.
 *
 * `enter` is a time-based entrance for above-the-fold content; the default
 * scroll reveal uses a CSS scroll-driven timeline where the browser supports
 * it, so nothing is ever hidden behind JavaScript and no animation runtime
 * ships in the bundle. `prefers-reduced-motion` disables both in the shared
 * stylesheet.
 */
export function Reveal({
  children,
  className,
  delayMs = 0,
  enter = false,
}: {
  children: ReactNode;
  className?: string;
  delayMs?: number;
  enter?: boolean;
}) {
  const style: RevealStyle | undefined =
    delayMs > 0 ? { "--reveal-delay": `${delayMs}ms` } : undefined;

  return (
    <div
      className={cn(enter ? "landing-enter" : "landing-reveal", className)}
      style={style}
    >
      {children}
    </div>
  );
}
