import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@curio/ui/components/tooltip";
import { InfoIcon } from "lucide-react";
import type { ReactElement } from "react";

export function SettingsTooltip({
  children,
  description,
}: {
  children: ReactElement;
  description: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent className="max-w-sm break-words">
        {description}
      </TooltipContent>
    </Tooltip>
  );
}

export function SettingsInfoIcon({
  description,
  label,
}: {
  description: string;
  label: string;
}) {
  return (
    <SettingsTooltip description={description}>
      <button
        aria-label={`More about ${label}`}
        className="group text-muted-foreground/70 hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex size-6 shrink-0 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none"
        type="button"
      >
        <InfoIcon aria-hidden="true" className="size-3.5" />
      </button>
    </SettingsTooltip>
  );
}

export function SettingsHelpTitle({
  description,
  title,
}: {
  description: string;
  title: string;
}) {
  return (
    <h3 className="text-foreground flex min-w-0 items-start gap-1.5 text-base font-medium">
      <span className="min-w-0 break-words">{title}</span>
      <span className="shrink-0">
        <SettingsInfoIcon description={description} label={title} />
      </span>
    </h3>
  );
}
