import { cn } from "@curio/ui/lib/utils";
import type { ToolUIPart } from "ai";
import {
  CheckCircleIcon,
  CircleIcon,
  ClockIcon,
  XCircleIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

type ToolState = ToolUIPart["state"];

const ACTIVE_TOOL_STATES: ReadonlySet<ToolState> = new Set([
  "approval-requested",
  "approval-responded",
  "input-available",
  "input-streaming",
]);

const STATUS_META: Record<
  ToolState,
  { readonly icon: ReactNode; readonly label: string }
> = {
  "approval-requested": {
    icon: <ClockIcon aria-hidden="true" className="text-warning size-3.5" />,
    label: "Awaiting Approval",
  },
  "approval-responded": {
    icon: (
      <CheckCircleIcon aria-hidden="true" className="text-info size-3.5" />
    ),
    label: "Responded",
  },
  "input-available": {
    icon: <ClockIcon aria-hidden="true" className="size-3.5" />,
    label: "Running",
  },
  "input-streaming": {
    icon: <CircleIcon aria-hidden="true" className="size-3.5" />,
    label: "Pending",
  },
  "output-available": {
    icon: (
      <CheckCircleIcon aria-hidden="true" className="text-success size-3.5" />
    ),
    label: "Completed",
  },
  "output-denied": {
    icon: <XCircleIcon aria-hidden="true" className="text-warning size-3.5" />,
    label: "Denied",
  },
  "output-error": {
    icon: (
      <XCircleIcon aria-hidden="true" className="text-destructive size-3.5" />
    ),
    label: "Error",
  },
};

export function CallChip({
  className,
  state,
}: {
  readonly className?: string;
  readonly state: ToolState;
}) {
  const isActive = ACTIVE_TOOL_STATES.has(state);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    let interval: number | undefined;

    if (isActive) {
      const startedAt = performance.now();
      interval = window.setInterval(() => {
        setElapsedSeconds(
          Math.floor((performance.now() - startedAt) / 1000)
        );
      }, 1000);
    }

    return () => {
      if (interval !== undefined) {
        window.clearInterval(interval);
      }
    };
  }, [isActive]);

  const meta = STATUS_META[state];

  return (
    <span className={cn("call-chip", className)} data-state={state}>
      <span aria-hidden="true" className="call-chip-fill" />
      <span className="relative z-10 inline-flex items-center gap-1.5">
        {meta.icon}
        <span>{meta.label}</span>
        {isActive && elapsedSeconds > 0 ? (
          <span aria-hidden="true" className="tabular-nums opacity-70">
            {`${elapsedSeconds}s`}
          </span>
        ) : null}
      </span>
    </span>
  );
}
