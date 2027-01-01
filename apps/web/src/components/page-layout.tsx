import { cn } from "@curio/ui/lib/utils";
import type { ComponentProps, ReactNode } from "react";

/**
 * Shared page frame. Every non-split page (Courses, Settings, fallbacks)
 * uses the same horizontal rhythm so navigation never changes the measure.
 */
export function PageContainer({
  children,
  className,
  width = "default",
  ...props
}: ComponentProps<"div"> & {
  width?: "default" | "narrow";
}) {
  return (
    <div
      className={cn(
        width === "narrow" ? "page-container-narrow" : "page-container",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  actions,
  description,
  eyebrow,
  title,
}: {
  actions?: ReactNode;
  description?: string;
  eyebrow?: string;
  title: string;
}) {
  return (
    <header className="mb-8 flex flex-col gap-5 sm:mb-10 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="min-w-0 flex-1">
        {eyebrow === undefined ? null : (
          <p className="section-label mb-3 break-words">{eyebrow}</p>
        )}
        <h1 className="page-title break-words">{title}</h1>
        {description === undefined ? null : (
          <p className="page-description break-words">{description}</p>
        )}
      </div>
      {actions === undefined ? null : (
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:max-w-[50%] sm:shrink-0 sm:justify-end sm:pt-1">
          {actions}
        </div>
      )}
    </header>
  );
}

export function SectionHeader({
  children,
  className,
  note,
}: {
  children: string;
  className?: string;
  note?: string;
}) {
  return (
    <div
      className={cn(
        "mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1",
        className
      )}
    >
      <h2 className="text-foreground min-w-0 text-xl font-medium tracking-tight break-words">
        {children}
      </h2>
      {note !== undefined && note !== "" ? (
        <p className="text-muted-foreground min-w-0 text-xs break-words">
          {note}
        </p>
      ) : null}
    </div>
  );
}
