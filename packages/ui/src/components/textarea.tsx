import { cn } from "cn";
import * as React from "react";

function Textarea({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"textarea"> & {
  variant?: "default" | "unstyled";
}) {
  return (
    <textarea
      data-slot="textarea"
      data-variant={variant}
      className={cn(
        variant === "unstyled"
          ? "flex field-sizing-content w-full resize-none rounded-none border-0 bg-transparent px-3 py-2.5 text-base leading-6 shadow-none ring-0 outline-none focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent"
          : "border-input bg-background placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-ring/25 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 flex field-sizing-content min-h-20 w-full resize-none rounded-md border px-3 py-2 text-sm leading-relaxed transition duration-150 ease-out outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-2 dark:bg-white/[0.03]",
        className
      )}
      {...props}
    />
  );
}

export { Textarea };
