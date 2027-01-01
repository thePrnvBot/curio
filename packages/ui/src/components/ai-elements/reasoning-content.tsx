"use client";

import { CollapsibleContent } from "@curio/ui/components/collapsible";
import { cjk } from "@streamdown/cjk";
import { cn } from "cn";
import { memo } from "react";
import type { ComponentProps } from "react";
import { Streamdown } from "streamdown";

import { SafeMarkdownImage } from "./message-response";
import { streamdownCodePlugin } from "./streamdown-code-plugin";
import { MarkdownTable } from "./table";

export type ReasoningContentProps = ComponentProps<
  typeof CollapsibleContent
> & {
  children: string;
};

const streamdownComponents = {
  img: SafeMarkdownImage,
  table: MarkdownTable,
};

const streamdownPlugins = { cjk, code: streamdownCodePlugin };

export const ReasoningContent = memo(
  ({ className, children, ...props }: ReasoningContentProps) => (
    <CollapsibleContent
      keepMounted
      className={cn("mt-4 min-w-0", className)}
      data-slot="reasoning-content"
      variant="reasoning"
      {...props}
    >
      <Streamdown
        className="min-w-0 space-y-0"
        components={streamdownComponents}
        data-slot="reasoning-content"
        plugins={streamdownPlugins}
      >
        {children}
      </Streamdown>
    </CollapsibleContent>
  )
);

ReasoningContent.displayName = "ReasoningContent";
