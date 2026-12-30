"use client";

import { Badge } from "@curio/ui/components/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@curio/ui/components/collapsible";
import { cn } from "@curio/ui/lib/utils";
import type { DynamicToolUIPart, ToolUIPart } from "ai";
import {
  CheckCircleIcon,
  ChevronDownIcon,
  CircleIcon,
  ClockIcon,
  WrenchIcon,
  XCircleIcon,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { isValidElement } from "react";

import { CodeBlock } from "./code-block";

export type ToolProps = ComponentProps<typeof Collapsible>;

export const Tool = ({ className, ...props }: ToolProps) => (
  <Collapsible className={cn("group", className)} variant="tool" {...props} />
);

export type ToolPart = ToolUIPart | DynamicToolUIPart;

export type ToolHeaderProps = {
  title?: string;
  className?: string;
} & (
  | { type: ToolUIPart["type"]; state: ToolUIPart["state"]; toolName?: never }
  | {
      type: DynamicToolUIPart["type"];
      state: DynamicToolUIPart["state"];
      toolName: string;
    }
);

const statusLabels: Record<ToolPart["state"], string> = {
  "approval-requested": "Awaiting Approval",
  "approval-responded": "Responded",
  "input-available": "Running",
  "input-streaming": "Pending",
  "output-available": "Completed",
  "output-denied": "Denied",
  "output-error": "Error",
};

const statusIcons: Record<ToolPart["state"], ReactNode> = {
  "approval-requested": <ClockIcon className="text-warning size-4" />,
  "approval-responded": <CheckCircleIcon className="text-info size-4" />,
  "input-available": <ClockIcon className="size-4 animate-pulse" />,
  "input-streaming": <CircleIcon className="size-4" />,
  "output-available": <CheckCircleIcon className="text-success size-4" />,
  "output-denied": <XCircleIcon className="text-warning size-4" />,
  "output-error": <XCircleIcon className="text-destructive size-4" />,
};

const getStatusBadge = (status: ToolPart["state"]) => (
  <Badge variant="secondary">
    {statusIcons[status]}
    {statusLabels[status]}
  </Badge>
);

export const ToolHeader = ({
  className,
  title,
  type,
  state,
  toolName,
  ...props
}: ToolHeaderProps) => {
  const derivedName =
    type === "dynamic-tool" ? toolName : type.split("-").slice(1).join("-");

  return (
    <CollapsibleTrigger
      className={cn("flex w-full items-center justify-between", className)}
      variant="tool"
      {...props}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <WrenchIcon className="text-muted-foreground size-3.5 shrink-0" />
        <span className="text-foreground truncate text-xs font-medium">
          {title ?? derivedName}
        </span>
        {getStatusBadge(state)}
      </div>
      <ChevronDownIcon className="text-muted-foreground size-3.5 shrink-0 transition-transform group-data-open:rotate-180" />
    </CollapsibleTrigger>
  );
};

export type ToolContentProps = ComponentProps<typeof CollapsibleContent>;

export const ToolContent = ({ className, ...props }: ToolContentProps) => (
  <CollapsibleContent className={className} variant="tool" {...props} />
);

export type ToolErrorDisplayProps = ComponentProps<"div">;

export const ToolErrorDisplay = ({
  className,
  ...props
}: ToolErrorDisplayProps) => (
  <div
    className={cn(
      "bg-destructive/10 ring-destructive/20 text-destructive p-3 text-xs ring-1",
      className
    )}
    {...props}
  />
);

export type ToolInputProps = ComponentProps<"div"> & {
  input: ToolPart["input"];
  /**
   * Human-readable rendering of the input (compact description, size,
   * preview hints). When provided the raw JSON is never rendered — for
   * artifact-sized inputs, stringifying per chunk is the whole problem.
   */
  summary?: ReactNode;
};

const MAX_TOOL_INPUT_JSON_CHARS = 2048;

function formatToolInputJson(input: ToolInputProps["input"]) {
  let printed: string;

  try {
    printed = JSON.stringify(input, null, 2) ?? "undefined";
  } catch {
    return "[input could not be displayed]";
  }

  if (printed.length <= MAX_TOOL_INPUT_JSON_CHARS) {
    return printed;
  }

  return `${printed.slice(0, MAX_TOOL_INPUT_JSON_CHARS)}\n… (${printed.length.toLocaleString()} characters total)`;
}

export const ToolInput = ({
  className,
  input,
  summary,
  ...props
}: ToolInputProps) => (
  <div className={cn("space-y-2 overflow-hidden", className)} {...props}>
    <h4 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
      Parameters
    </h4>
    {summary === undefined ? (
      <div className="bg-muted/50">
        <CodeBlock code={formatToolInputJson(input)} language="json" />
      </div>
    ) : (
      summary
    )}
  </div>
);

export type ToolOutputProps = ComponentProps<"div"> & {
  output: ToolPart["output"];
  errorText: ToolPart["errorText"];
};

export const ToolOutput = ({
  className,
  output,
  errorText,
  ...props
}: ToolOutputProps) => {
  const hasOutput = output !== undefined && output !== null;
  const hasErrorText = errorText !== undefined && errorText !== "";

  if (!hasOutput && !hasErrorText) {
    return null;
  }

  const outputTag = Object.prototype.toString.call(output);
  let outputNode: ReactNode = null;

  if (isValidElement(output)) {
    outputNode = output;
  } else if (outputTag === "[object Object]" || outputTag === "[object Array]") {
    outputNode = (
      <CodeBlock code={JSON.stringify(output, null, 2) ?? ""} language="json" />
    );
  } else if (outputTag === "[object String]") {
    outputNode = <CodeBlock code={String(output)} language="json" />;
  } else if (outputTag === "[object Number]" || outputTag === "[object Boolean]") {
    outputNode = <div>{String(output)}</div>;
  }

  return (
    <div className={cn("space-y-2", className)} {...props}>
      <h4 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
        {hasErrorText ? "Error" : "Result"}
      </h4>
      <div
        className={cn(
          "overflow-x-auto text-xs [&_table]:w-full",
          hasErrorText
            ? "bg-destructive/10 ring-destructive/20 text-destructive ring-1"
            : "bg-muted/50 text-foreground"
        )}
      >
        {hasErrorText && <div className="p-4">{errorText}</div>}
        {!hasErrorText && outputNode}
      </div>
    </div>
  );
};
