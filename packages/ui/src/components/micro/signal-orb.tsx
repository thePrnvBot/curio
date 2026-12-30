import { cn } from "@curio/ui/lib/utils";

export function SignalOrb({
  className,
  label,
  state,
}: {
  readonly className?: string;
  readonly label?: string;
  readonly state: "idle" | "listening" | "speaking" | "thinking";
}) {
  return (
    <span
      aria-hidden={label === undefined ? true : undefined}
      aria-label={label}
      className={cn("signal-orb", className)}
      data-state={state}
      role={label === undefined ? undefined : "img"}
    >
      <span className="signal-orb-ring signal-orb-ring-one" />
      <span className="signal-orb-ring signal-orb-ring-two" />
      <span className="signal-orb-core" />
    </span>
  );
}
