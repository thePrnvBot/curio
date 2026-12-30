import {
  Tool,
  ToolContent,
  ToolErrorDisplay,
  ToolHeader,
  ToolInput,
} from "@curio/ui/components/ai-elements/tool";
import type { ToolUIPart } from "ai";
import { Option } from "effect";
import type { ReactNode } from "react";

import { toolFailureMessage } from "@/utils/chat-error-state";
import { toArtifactData } from "@/utils/chat-schemas";
import {
  aggregateToolStates,
  groupedToolTitle,
} from "@/utils/chat-tool-groups";
import type { ArtifactUIData } from "@/utils/ui-messages";

import { ArtifactPreviewer } from "./chat-artifact-preview";

/** Compact artifact sizes; one decimal below ten, none above. */
export function formatArtifactSize(contentLength: number): string {
  if (contentLength < 1024) {
    return `${contentLength} B`;
  }
  const kilobytes = contentLength / 1024;
  if (kilobytes < 1024) {
    return `${kilobytes < 10 ? Math.round(kilobytes * 10) / 10 : Math.round(kilobytes)} KB`;
  }
  const megabytes = kilobytes / 1024;
  return `${megabytes < 10 ? Math.round(megabytes * 10) / 10 : Math.round(megabytes)} MB`;
}

/** The one-line header summary for the artifact tool row. */
export function artifactToolTitle(
  state: ToolUIPart["state"],
  artifactTitle: Option.Option<string>
): string {
  const title = Option.getOrElse(artifactTitle, () => "Artifact");
  if (state === "output-available") {
    return `${title} ready`;
  }
  if (state === "output-error" || state === "output-denied") {
    return `${title} failed`;
  }
  return `Building ${title.toLocaleLowerCase() === "artifact" ? "your artifact" : title}…`;
}

/** The artifact's own title, when the payload carried one. */
function artifactHeaderTitle(
  artifactData: Option.Option<ArtifactUIData>
): Option.Option<string> {
  return Option.match(artifactData, {
    onNone: () => Option.none(),
    onSome: (data) => data.title,
  });
}

/** Compact description + size, or a quiet note while the artifact streams. */
function artifactInputSummary(
  artifactData: Option.Option<ArtifactUIData>,
  state: ToolUIPart["state"]
): ReactNode {
  if (Option.isNone(artifactData)) {
    if (state === "output-error") {
      return (
        <p className="text-muted-foreground text-xs leading-5">
          The artifact could not be built.
        </p>
      );
    }
    if (state === "output-denied") {
      return (
        <p className="text-muted-foreground text-xs leading-5">
          The artifact was not published.
        </p>
      );
    }
    return (
      <p className="text-muted-foreground text-xs leading-5">
        {state === "output-available"
          ? "The artifact payload could not be read."
          : "The Director is writing the artifact — its content arrives as it is built."}
      </p>
    );
  }

  const { content, mediaType, summary, title } = artifactData.value;
  return (
    <div className="space-y-1">
      {Option.isSome(title) && (
        <p className="text-foreground truncate text-xs font-medium">
          {title.value}
        </p>
      )}
      {Option.isSome(summary) && (
        <p className="text-muted-foreground line-clamp-2 text-xs leading-5">
          {summary.value}
        </p>
      )}
      <p className="text-muted-foreground/70 font-mono text-[11px] tabular-nums">
        {formatArtifactSize(content.length)} · {mediaType}
      </p>
    </div>
  );
}

/**
 * Collapsible card for the Director's artifact-generation tool call. The
 * collapsed row is a one-line human summary; the expanded content is a
 * compact description plus the artifact's size — never the raw JSON, whose
 * payload IS the whole artifact. `hideArtifact` lets the transcript suppress
 * the in-card preview when the same artifact is already rendered as a
 * separate inline card.
 */
export function ArtifactToolView({
  hideArtifact,
  parts,
}: {
  hideArtifact: boolean;
  parts: readonly ToolUIPart[];
}) {
  const [firstPart] = parts;
  if (firstPart === undefined) {
    return null;
  }
  const state = aggregateToolStates(parts);
  // Only the committed input carries a decodable artifact payload; while
  // the call streams, the header falls back to the generic "building" line.
  let firstArtifactData: Option.Option<ArtifactUIData> = Option.none();
  for (const part of parts) {
    if (part.state === "output-available") {
      const artifactData = toArtifactData(part.input);
      if (Option.isSome(artifactData)) {
        firstArtifactData = artifactData;
        break;
      }
    }
  }

  return (
    <Tool defaultOpen={false}>
      <ToolHeader
        state={state}
        title={groupedToolTitle(
          artifactToolTitle(state, artifactHeaderTitle(firstArtifactData)),
          parts.length
        )}
        type={firstPart.type}
      />
      <ToolContent>
        {parts.map((part, partIndex) => {
          const inlineArtifactData: Option.Option<ArtifactUIData> =
            part.state === "output-available"
              ? toArtifactData(part.input)
              : Option.none();
          const hasFailure =
            part.state === "output-error" || part.state === "output-denied";
          return (
            <div
              className={
                partIndex > 0
                  ? "border-border/70 space-y-3 border-t pt-3"
                  : "space-y-3"
              }
              key={part.toolCallId}
            >
              {part.input !== undefined && (
                <ToolInput
                  input={part.input}
                  summary={artifactInputSummary(inlineArtifactData, part.state)}
                />
              )}
              {hasFailure && (
                <ToolErrorDisplay>
                  {toolFailureMessage(part, {
                    denied: "This artifact was not approved for publishing.",
                    error: "The artifact could not be built.",
                  })}
                </ToolErrorDisplay>
              )}
              {part.state === "output-available" &&
                Option.isSome(inlineArtifactData) &&
                !hideArtifact && (
                  <ArtifactPreviewer data={inlineArtifactData.value} />
                )}
            </div>
          );
        })}
      </ToolContent>
    </Tool>
  );
}
