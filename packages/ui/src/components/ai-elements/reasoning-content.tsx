"use client";

import { CollapsibleContent } from "@curio/ui/components/collapsible";
import { cjk } from "@streamdown/cjk";
import { cn } from "cn";
import { memo } from "react";
import type { ComponentProps } from "react";
import { Streamdown } from "streamdown";

import { streamdownCodePlugin } from "./streamdown-code-plugin";

export type ReasoningContentProps = ComponentProps<
  typeof CollapsibleContent
> & {
  children: string;
};

const streamdownPlugins = { cjk, code: streamdownCodePlugin };

export const ReasoningContent = memo(
  ({ className, children, ...props }: ReasoningContentProps) => (
    <CollapsibleContent
      keepMounted
      className={cn("mt-4", className)}
      data-slot="reasoning-content"
      variant="reasoning"
      {...props}
    >
      <Streamdown plugins={streamdownPlugins}>{children}</Streamdown>
    </CollapsibleContent>
  )
);

ReasoningContent.displayName = "ReasoningContent";
