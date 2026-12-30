import { cn } from "cn";
import * as React from "react";

type SkeletonRadius = "default" | "md" | "none" | "sm" | "xl" | "full";

const SKELETON_RADII: Record<SkeletonRadius, string> = {
  default: "rounded-lg",
  full: "rounded-full",
  md: "rounded-md",
  none: "rounded-none",
  sm: "rounded-sm",
  xl: "rounded-xl",
};

function Skeleton({
  className,
  rounding = "default",
  ...props
}: React.ComponentProps<"div"> & { rounding?: SkeletonRadius }) {
  return (
    <div
      aria-hidden="true"
      data-slot="skeleton"
      data-rounding={rounding}
      className={cn(
        "bg-muted motion-safe:animate-pulse",
        SKELETON_RADII[rounding],
        className
      )}
      {...props}
    />
  );
}

export { Skeleton };
