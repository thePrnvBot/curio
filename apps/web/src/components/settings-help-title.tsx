import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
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
}): ReactElement {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={children} />
        <TooltipContent className="max-w-sm text-xs leading-relaxed">
          {description}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function SettingsInfoIcon({
  description,
  label,
}: {
  description: string;
  label: string;
}): ReactElement {
  return (
    <SettingsTooltip description={description}>
      <button
        aria-label={`More about ${label}`}
        className="group inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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
}): ReactElement {
  return (
    <h3 className="text-foreground flex items-center gap-1.5 text-sm font-medium">
      <span>{title}</span>
      <SettingsInfoIcon description={description} label={title} />
    </h3>
  );
}
