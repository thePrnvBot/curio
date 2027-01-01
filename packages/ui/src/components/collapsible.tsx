"use client";

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

const collapsibleVariants = cva("", {
  variants: {
    variant: {
      default: "",
      tool: "bg-card border-border/80 mb-1 w-full overflow-hidden rounded-lg border",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

const collapsibleTriggerVariants = cva("", {
  variants: {
    variant: {
      default: "",
      tool: "focus-visible:ring-ring/40 hover:bg-muted/40 gap-2 px-3 py-2 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset",
      reasoning:
        "text-muted-foreground focus-visible:ring-ring/40 hover:text-foreground gap-2 rounded-md text-base font-medium transition-colors outline-none focus-visible:ring-2",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

const collapsibleContentVariants = cva("", {
  variants: {
    variant: {
      default: "",
      tool: "text-popover-foreground border-border/70 space-y-3 border-t p-3 text-sm outline-none",
      reasoning: "text-muted-foreground text-base outline-none",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

function Collapsible({
  className,
  variant = "default",
  ...props
}: CollapsiblePrimitive.Root.Props & VariantProps<typeof collapsibleVariants>) {
  return (
    <CollapsiblePrimitive.Root
      className={cn(collapsibleVariants({ variant }), className)}
      data-slot="collapsible"
      {...props}
    />
  );
}

function CollapsibleTrigger({
  className,
  variant = "default",
  ...props
}: CollapsiblePrimitive.Trigger.Props &
  VariantProps<typeof collapsibleTriggerVariants>) {
  return (
    <CollapsiblePrimitive.Trigger
      className={cn(collapsibleTriggerVariants({ variant }), className)}
      data-slot="collapsible-trigger"
      {...props}
    />
  );
}

function CollapsibleContent({
  className,
  variant = "default",
  ...props
}: CollapsiblePrimitive.Panel.Props &
  VariantProps<typeof collapsibleContentVariants>) {
  return (
    <CollapsiblePrimitive.Panel
      className={cn(collapsibleContentVariants({ variant }), className)}
      data-slot="collapsible-content"
      {...props}
    />
  );
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
