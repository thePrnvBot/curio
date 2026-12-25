import { Link } from "@tanstack/react-router";
import type {
  ErrorComponentProps,
  NotFoundRouteProps,
} from "@tanstack/react-router";
import { CompassIcon } from "lucide-react";
import { useEffect } from "react";

import { logger } from "@/utils/logger";

/**
 * Route-level fallbacks: TanStack used to render an unstyled
 * `<div>Not Found</div>` and a raw stack-less error dump. Both now share one
 * styled card with a way back home.
 */

const primaryActionClass =
  "bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-ring inline-flex h-9 items-center justify-center rounded-md px-3.5 text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none";
const secondaryActionClass =
  "border-border bg-background hover:bg-muted/60 focus-visible:ring-ring inline-flex h-9 items-center justify-center rounded-md border px-3.5 text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none";

function FallbackCard(props: {
  readonly heading: string;
  readonly explanation: string;
  readonly isError?: boolean;
  readonly onRetry?: () => void;
}) {
  return (
    <div className="bg-background flex min-h-0 flex-1 items-center justify-center px-6 py-16">
      <div
        className="surface-card w-full max-w-sm p-8 text-center"
        role={props.isError === true ? "alert" : undefined}
      >
        <span className="border-border bg-card text-muted-foreground mx-auto flex size-11 items-center justify-center rounded-xl border shadow-xs">
          <CompassIcon aria-hidden="true" className="size-5" />
        </span>
        <h1 className="mt-5 text-[20px] font-semibold tracking-[-0.025em]">
          {props.heading}
        </h1>
        <p className="text-muted-foreground mt-2 text-[13px] leading-6">
          {props.explanation}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {props.onRetry === undefined ? null : (
            <button
              className={primaryActionClass}
              onClick={props.onRetry}
              type="button"
            >
              Try again
            </button>
          )}
          <Link
            className={
              props.onRetry === undefined
                ? primaryActionClass
                : secondaryActionClass
            }
            to="/"
          >
            Take me home
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Shown for any unmatched URL. */
export function RouteNotFoundComponent(props: NotFoundRouteProps) {
  return (
    <FallbackCard
      explanation={
        (typeof props.data === "string" && props.data) ||
        "The page you are looking for does not exist or has moved."
      }
      heading="Page not found"
    />
  );
}

/** Shown when a route render or loader throws. */
export function RouteErrorComponent(props: ErrorComponentProps) {
  useEffect(() => {
    logger.error("Route render failed", props.error);
  }, [props.error]);

  const handleRetry = props.reset;

  return (
    <FallbackCard
      explanation="Something went wrong while rendering this page. You can retry without losing your place, or return home."
      heading="Something went wrong"
      isError
      onRetry={handleRetry}
    />
  );
}
