import { IconLoader } from "@tabler/icons-react";
import { cn } from "cn";
import * as React from "react";

function Spinner({ className, stroke, ...props }: React.ComponentProps<"svg">) {
  return (
    <IconLoader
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
