import { CodeBlock } from "@curio/ui/components/ai-elements/code-block";
import {
  Tool,
  ToolContent,
  ToolErrorDisplay,
  ToolHeader,
  ToolInput,
} from "@curio/ui/components/ai-elements/tool";
import type { ToolUIPart } from "ai";
import { Option } from "effect";
import { ExternalLinkIcon, GlobeIcon, SearchIcon } from "lucide-react";
import type { ReactNode } from "react";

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

/**
 * Collapsible cards for the Director's web tool calls. They render whatever
 * the stream has committed so far, so a search or page read shows as running
 * while the agent is away and completes on its own when the durable run
 * streams back in. The tool name picks the decoder for the committed output;
 * a malformed payload degrades to an empty card body instead of crashing.
 */

const WEB_MAX_RESULTS_SHOWN = 8;
const WEB_READ_MARKDOWN_PREVIEW_CHARS = 6000;

const WEB_TOOL_LABELS: Record<string, string> = {
  web_read: "Read page",
  web_search: "Web search",
};

function WebSearchResults({
  output,
}: {
  output: WebSearchToolOutputView;
}): ReactNode {
  if (output.blocked) {
    return (
      <p className="text-muted-foreground text-xs">
        {Option.getOrElse(
          output.note,
          () => "DuckDuckGo temporarily blocked the search."
        )}
      </p>
    );
  }
  if (output.results.length === 0) {
    return (
      <p className="text-muted-foreground text-xs">
        {Option.getOrElse(output.error, () => "No results.")}
      </p>
    );
  }
  return (
    <ul className="divide-border border-border bg-muted/20 divide-y overflow-hidden rounded-lg border">
      {output.results
        .slice(0, WEB_MAX_RESULTS_SHOWN)
        .map((result, resultIndex) => (
          <li
            className="min-w-0 space-y-1 p-3"
            key={`${result.url}-${resultIndex}`}
          >
            <a
              className="text-foreground flex items-center gap-1.5 text-xs font-medium hover:underline"
              href={result.url}
              rel="noreferrer noopener"
              target="_blank"
            >
              <span className="truncate">
                {result.title.length > 0 ? result.title : result.url}
              </span>
              <ExternalLinkIcon className="text-muted-foreground size-3 shrink-0" />
            </a>
            {result.snippet.length > 0 && (
              <p className="text-muted-foreground line-clamp-3 text-xs">
                {result.snippet}
              </p>
            )}
          </li>
        ))}
    </ul>
  );
}

function WebReadContent({
  output,
}: {
  output: WebReadToolOutputView;
}): ReactNode {
  if (Option.isSome(output.error)) {
    return <p className="text-destructive text-xs">{output.error.value}</p>;
  }
  if (output.markdown === "") {
    return null;
  }
  const markdownPreview =
    output.markdown.length > WEB_READ_MARKDOWN_PREVIEW_CHARS
      ? `${output.markdown.slice(0, WEB_READ_MARKDOWN_PREVIEW_CHARS)}…`
      : output.markdown;
  return (
    <div className="space-y-2">
      <CodeBlock code={markdownPreview} language="markdown" />
      {Option.isSome(output.note) && (
        <p className="text-muted-foreground text-xs">{output.note.value}</p>
      )}
    </div>
  );
}

/** The committed output decodes per tool; anything else has no body. */
function webToolBody(
  toolName: string,
  committedOutput: unknown
): Option.Option<ReactNode> {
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

function webToolContent(part: ToolUIPart, toolName: string): ReactNode {
  if (!toolName.startsWith("web_")) {
    return null;
  }
  // Without a committed output the card is pure "running" chrome; once one
  // arrives, the card stays and malformed payloads show a readable fallback.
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
          <p className="text-muted-foreground text-xs">
            {toolName === "web_search"
              ? "The search result could not be read."
              : "The page result could not be read."}
          </p>
        ))}
      </div>
    </div>
  );
}

/** Human one-liner for the call's input: the query or the page URL. */
function webToolInputSummary(
  toolName: string,
  input: unknown
): ReactNode | undefined {
  if (toolName === "web_search") {
    const query = toWebSearchToolQuery(input);
    if (Option.isNone(query)) {
      return undefined;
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
      return undefined;
    }
    return (
      <p className="truncate text-xs">
        <span className="text-muted-foreground">Reading </span>
        <span className="text-foreground break-all">{url.value}</span>
      </p>
    );
  }
  return undefined;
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
  // isToolUIPart guarantees type === `tool-${string}`.
  const toolName = firstPart.type.slice("tool-".length);
  const label = WEB_TOOL_LABELS[toolName] ?? toolName;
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
