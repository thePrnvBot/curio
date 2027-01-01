import { cn } from "@curio/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import type { ComponentProps, ReactElement, ReactNode } from "react";

import { SettingsHelpTitle } from "@/components/settings-help-title";

export function SettingsRow({
  children,
  description,
  title,
}: {
  children: ReactNode;
  description: string;
  title: string;
}) {
  return (
    <div className="grid gap-y-3 px-4 py-4 sm:px-5 sm:py-5 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] md:items-start md:gap-x-8">
      <div className="md:pt-1">
        <SettingsHelpTitle description={description} title={title} />
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function SettingsGroup({
  children,
  id,
  label,
}: {
  children: ReactNode;
  id: string;
  label: string;
}) {
  return (
    <section
      aria-labelledby={`settings-${id}-title`}
      className="surface-card scroll-mt-20 overflow-hidden"
      id={id}
    >
      <header className="border-border border-b px-5 py-4">
        <h2
          className="text-foreground text-lg font-medium"
          id={`settings-${id}-title`}
        >
          {label}
        </h2>
      </header>
      <div className="divide-border divide-y">{children}</div>
    </section>
  );
}

interface SegmentedOption {
  readonly icon?: ReactElement;
  readonly label: string;
  readonly value: string;
}

export function SegmentedControl({
  ariaLabel,
  onSelect,
  options,
  value,
}: {
  ariaLabel: string;
  onSelect: (value: string) => void;
  options: readonly SegmentedOption[];
  value: string;
}) {
  return (
    <fieldset
      aria-label={ariaLabel}
      className="border-border bg-background inline-flex h-11 max-w-full min-w-0 items-stretch divide-x overflow-x-auto rounded-lg border sm:h-8"
    >
      {options.map((option) => {
        const isActive = value === option.value;

        return (
          <button
            aria-pressed={isActive}
            className={`focus-visible:ring-ring flex shrink-0 items-center justify-center gap-1.5 px-3 text-sm font-medium whitespace-nowrap transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset ${
              isActive
                ? "bg-primary text-primary-foreground font-medium"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
            key={option.value}
            onClick={() => {
              onSelect(option.value);
            }}
            type="button"
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </fieldset>
  );
}

export function SettingSwitch({
  ariaLabel,
  busy,
  checked,
  disabled,
  onToggle,
}: {
  ariaLabel: string;
  busy?: boolean;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      aria-busy={busy === true ? true : undefined}
      aria-checked={checked}
      aria-label={ariaLabel}
      className={cn(
        "focus-visible:ring-ring/40 inline-flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2",
        disabled === true ? "cursor-not-allowed opacity-60" : "cursor-pointer"
      )}
      disabled={disabled}
      onClick={onToggle}
      role="switch"
      type="button"
    >
      <span
        aria-hidden="true"
        className={cn(
          "relative h-5 w-9 rounded-full transition-colors",
          checked ? "bg-brand" : "bg-input"
        )}
      >
        <span
          className={cn(
            "bg-background absolute top-0.5 left-0.5 size-4 rounded-full shadow-xs transition-transform",
            checked ? "translate-x-4" : "translate-x-0"
          )}
        />
      </span>
    </button>
  );
}

const selectClass =
  "border-input bg-background/50 text-foreground focus-visible:border-ring focus-visible:ring-ring/25 h-8 rounded-lg border px-2.5 text-sm transition-all duration-150 outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50";

export function SettingsSelect({
  children,
  className,
  ...props
}: ComponentProps<"select">) {
  return (
    <span className={cn("relative inline-flex", className)}>
      <select
        className={`${selectClass} w-full appearance-none pr-8`}
        {...props}
      >
        {children}
      </select>
      <ChevronDownIcon
        aria-hidden="true"
        className="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2"
      />
    </span>
  );
}
