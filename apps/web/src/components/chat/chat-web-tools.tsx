import { CodeBlock } from "@curio/ui/components/ai-elements/code-block";
import {
  Tool,
  ToolContent,
  ToolErrorDisplay,
  ToolHeader,
  ToolInput,
} from "@curio/ui/components/ai-elements/tool";
import { SourceStack } from "@curio/ui/components/micro/source-stack";
import type { ToolUIPart } from "ai";
import { Option } from "effect";
import { GlobeIcon, SearchIcon } from "lucide-react";

import { toolFailureMessage } from "@/utils/chat-error-state";
import {
  toWebReadToolOutput,
  toWebReadToolUrl,
  toWebSearchToolOutput,
  toWebSearchToolQuery,
} from "@/utils/chat-schemas";
import type {
  WebReadToolOutputView,
  WebSearchToolOutputView,
} from "@/utils/chat-schemas";
import {
  aggregateToolStates,
  groupedToolTitle,
} from "@/utils/chat-tool-groups";

const WEB_MAX_RESULTS_SHOWN = 8;
const WEB_READ_MARKDOWN_PREVIEW_CHARS = 6000;

const WEB_TOOL_LABELS = new Map<string, string>([
  ["web_read", "Read page"],
  ["web_search", "Web search"],
]);

function optionText(value: Option.Option<string>, fallback: string) {
  const text = Option.getOrElse(value, () => "").trim();

  return text.length > 0 ? text : fallback;
}

function nonEmptyOptionText(value: Option.Option<string>) {
  if (Option.isNone(value)) {
    return null;
  }

  return value.value.trim().length > 0 ? value.value : null;
}

function WebSearchResults({ output }: { output: WebSearchToolOutputView }) {
  if (output.blocked) {
    return (
      <p className="text-muted-foreground text-sm leading-5 break-words">
        {optionText(output.note, "DuckDuckGo temporarily blocked the search.")}
      </p>
    );
  }

  if (output.results.length === 0) {
    return (
      <p className="text-muted-foreground text-sm leading-5 break-words">
        {optionText(output.error, "No results.")}
      </p>
    );
  }

  return (
    <SourceStack sources={output.results.slice(0, WEB_MAX_RESULTS_SHOWN)} />
  );
}

function WebReadContent({ output }: { output: WebReadToolOutputView }) {
  const errorText = nonEmptyOptionText(output.error);

  if (errorText !== null) {
    return (
      <p className="text-destructive text-sm leading-5 break-words whitespace-pre-wrap">
        {errorText}
      </p>
    );
  }

  if (output.markdown === "") {
    return null;
  }

  const markdownPreview =
    output.markdown.length > WEB_READ_MARKDOWN_PREVIEW_CHARS
      ? `${output.markdown.slice(0, WEB_READ_MARKDOWN_PREVIEW_CHARS)}…`
      : output.markdown;

  const noteText = nonEmptyOptionText(output.note);

  return (
    <div className="min-w-0 space-y-2">
      <CodeBlock code={markdownPreview} language="markdown" />
      {noteText !== null && (
        <p className="text-muted-foreground text-xs break-words">{noteText}</p>
      )}
    </div>
  );
}

function webToolBody(
  toolName: string,
  committedOutput: Parameters<typeof toWebSearchToolOutput>[0]
) {
  if (toolName === "web_search") {
    return Option.map(toWebSearchToolOutput(committedOutput), (output) => (
      <WebSearchResults output={output} />
    ));
  }

  if (toolName === "web_read") {
    return Option.map(toWebReadToolOutput(committedOutput), (output) => (
      <WebReadContent output={output} />
    ));
  }

  return Option.none();
}

function webToolContent(part: ToolUIPart, toolName: string) {
  if (!toolName.startsWith("web_")) {
    return null;
  }

  const body = webToolBody(toolName, part.output);

  if (
    Option.isNone(body) &&
    part.output === undefined &&
    part.state !== "output-available"
  ) {
    return null;
  }

  return (
    <div className="flex items-start gap-2">
      {toolName === "web_read" && (
        <GlobeIcon className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />
      )}
      {toolName === "web_search" && (
        <SearchIcon className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />
      )}
      <div className="min-w-0 flex-1">
        {Option.getOrElse(body, () => (
          <p className="text-muted-foreground text-sm leading-5 break-words">
            {toolName === "web_search"
              ? "The search result could not be read."
              : "The page result could not be read."}
          </p>
        ))}
      </div>
    </div>
  );
}

function webToolInputSummary(
  toolName: string,
  input: Parameters<typeof toWebSearchToolQuery>[0]
) {
  if (toolName === "web_search") {
    const query = toWebSearchToolQuery(input);

    if (Option.isNone(query)) {
      return null;
    }

    return (
      <p className="text-muted-foreground truncate text-xs">
        Searching for <span className="text-foreground">{query.value}</span>
      </p>
    );
  }

  if (toolName === "web_read") {
    const url = toWebReadToolUrl(input);

    if (Option.isNone(url)) {
      return null;
    }

    return (
      <p className="truncate text-xs">
        <span className="text-muted-foreground">Reading </span>
        <span className="text-foreground break-all">{url.value}</span>
      </p>
    );
  }

  return null;
}

function WebToolCallContent({
  part,
  toolName,
}: {
  part: ToolUIPart;
  toolName: string;
}) {
  const { input, state } = part;
  const hasFailure = state === "output-error" || state === "output-denied";

  return (
    <>
      {input !== undefined && (
        <ToolInput
          input={input}
          summary={webToolInputSummary(toolName, input)}
        />
      )}
      {hasFailure ? (
        <ToolErrorDisplay>
          {toolFailureMessage(part, {
            denied: "This web tool call was not approved.",
            error:
              toolName === "web_search"
                ? "The web search failed."
                : "The page could not be read.",
          })}
        </ToolErrorDisplay>
      ) : (
        webToolContent(part, toolName)
      )}
    </>
  );
}

export function WebToolView({ parts }: { parts: readonly ToolUIPart[] }) {
  const [firstPart] = parts;

  if (firstPart === undefined) {
    return null;
  }

  const toolName = firstPart.type.slice("tool-".length);
  const label = WEB_TOOL_LABELS.get(toolName) ?? toolName;
  const state = aggregateToolStates(parts);

  return (
    <Tool key={firstPart.toolCallId}>
      <ToolHeader
        state={state}
        title={groupedToolTitle(label, parts.length)}
        type={firstPart.type}
      />
      <ToolContent>
        {parts.map((part, partIndex) => (
          <div
            className={
              partIndex > 0
                ? "border-border/70 space-y-3 border-t pt-3"
                : "space-y-3"
            }
            key={part.toolCallId}
          >
            <WebToolCallContent part={part} toolName={toolName} />
          </div>
        ))}
      </ToolContent>
    </Tool>
  );
}
