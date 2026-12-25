import { cn } from "cn";
import { LoaderCircleIcon } from "lucide-react";
import * as React from "react";

function Spinner({ className, stroke, ...props }: React.ComponentProps<"svg">) {
  return (
    <LoaderCircleIcon
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn("size-4 animate-spin", className)}
      {...(stroke === undefined ? {} : { stroke })}
      {...props}
    />
  );
}

export { Spinner };
