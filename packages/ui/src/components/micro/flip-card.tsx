import { cn } from "@curio/ui/lib/utils";
import { useState } from "react";
import type { ReactNode } from "react";

export function FlipCard({
  back,
  className,
  front,
  label,
}: {
  readonly back: ReactNode;
  readonly className?: string;
  readonly front: ReactNode;
  readonly label: string;
}) {
  const [isFlipped, setIsFlipped] = useState(false);

  return (
    <div className={cn("flip-card", className)} data-flipped={isFlipped}>
      <div className="flip-card-inner">
        <div
          aria-hidden={isFlipped ? true : undefined}
          className="flip-card-face surface-card flex flex-col p-5"
          inert={isFlipped ? true : undefined}
        >
          <div className="min-h-0 flex-1">{front}</div>
          <button
            aria-label={`Reveal explanation for ${label}`}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring mt-3 inline-flex w-fit items-center rounded-md text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
            onClick={() => {
              setIsFlipped(true);
            }}
            type="button"
          >
            Reveal card
          </button>
        </div>
        <div
          aria-hidden={isFlipped ? undefined : true}
          className="flip-card-face flip-card-back surface-card flex flex-col p-5"
          inert={isFlipped ? undefined : true}
        >
          <div className="min-h-0 flex-1">{back}</div>
          <button
            aria-label={`Show prompt for ${label}`}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring mt-3 inline-flex w-fit items-center rounded-md text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
            onClick={() => {
              setIsFlipped(false);
            }}
            type="button"
          >
            Show prompt
          </button>
        </div>
      </div>
    </div>
  );
}
