import { cn } from "@curio/ui/lib/utils";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

const ACTION_CLASS =
  "border-border bg-white/[0.03] text-foreground hover:bg-muted focus-visible:ring-ring mt-3 inline-flex h-8 w-fit shrink-0 items-center rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none";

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
  const frontFaceRef = useRef<HTMLDivElement>(null);
  const backFaceRef = useRef<HTMLDivElement>(null);
  const previousFlippedRef = useRef(isFlipped);

  useEffect(() => {
    if (previousFlippedRef.current === isFlipped) {
      return;
    }

    previousFlippedRef.current = isFlipped;
    const activeFace = isFlipped ? backFaceRef.current : frontFaceRef.current;
    activeFace?.focus();
  }, [isFlipped]);

  return (
    <div
      className={cn("flip-card min-w-0", className)}
      data-flipped={isFlipped}
    >
      <div className="flip-card-inner">
        <div
          aria-hidden={isFlipped ? true : undefined}
          className="flip-card-face surface-card flex min-w-0 flex-col p-5 outline-none"
          inert={isFlipped ? true : undefined}
          ref={frontFaceRef}
          tabIndex={-1}
        >
          <div className="flip-card-content">{front}</div>
          <button
            aria-label={`Reveal explanation for ${label}`}
            className={ACTION_CLASS}
            onClick={() => {
              setIsFlipped(true);
            }}
            type="button"
          >
            Reveal explanation
          </button>
        </div>
        <div
          aria-hidden={isFlipped ? undefined : true}
          className="flip-card-face flip-card-back surface-card flex min-w-0 flex-col p-5 outline-none"
          inert={isFlipped ? undefined : true}
          ref={backFaceRef}
          tabIndex={-1}
        >
          <div className="flip-card-content">{back}</div>
          <button
            aria-label={`Show prompt for ${label}`}
            className={ACTION_CLASS}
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
