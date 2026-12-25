import { cn } from "cn";
import * as React from "react";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      data-slot="skeleton"
      className={cn(
        "bg-muted rounded-lg [animation-duration:1.8s] motion-safe:animate-pulse",
        className
      )}
      {...props}
    />
  );
}

export { Skeleton };
