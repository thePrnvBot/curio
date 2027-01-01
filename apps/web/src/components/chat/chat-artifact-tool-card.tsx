import {
  Tool,
  ToolContent,
  ToolErrorDisplay,
  ToolHeader,
  ToolInput,
} from "@curio/ui/components/ai-elements/tool";
import type { ToolUIPart } from "ai";
import { Option } from "effect";

import { toolFailureMessage } from "@/utils/chat-error-state";
import { toArtifactData } from "@/utils/chat-schemas";
import {
  aggregateToolStates,
  groupedToolTitle,
} from "@/utils/chat-tool-groups";
import type { ArtifactUIData } from "@/utils/ui-messages";

import { ArtifactPreviewer } from "./chat-artifact-preview";

function formatArtifactSize(contentLength: number) {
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

function artifactToolTitle(
  state: ToolUIPart["state"],
  artifactTitle: Option.Option<string>,
  hasReadableArtifact: boolean
) {
  const rawTitle = Option.getOrElse(artifactTitle, () => "").trim();
  const title = rawTitle.length > 0 ? rawTitle : "Artifact";

  if (state === "output-available") {
    return hasReadableArtifact
      ? `${title} ready`
      : `${title} could not be read`;
  }

  if (state === "output-error" || state === "output-denied") {
    return `${title} failed`;
  }

  return `Building ${title.toLocaleLowerCase() === "artifact" ? "your artifact" : title}…`;
}

function artifactHeaderTitle(artifactData: Option.Option<ArtifactUIData>) {
  return Option.match(artifactData, {
    onNone: () => Option.none(),
    onSome: (data) => data.title,
  });
}

function artifactInputSummary(
  artifactData: Option.Option<ArtifactUIData>,
  state: ToolUIPart["state"]
) {
  if (Option.isNone(artifactData)) {
    if (state === "output-error") {
      return (
        <p className="text-muted-foreground text-sm leading-5">
          The artifact could not be built.
        </p>
      );
    }

    if (state === "output-denied") {
      return (
        <p className="text-muted-foreground text-sm leading-5">
          The artifact was not published.
        </p>
      );
    }

    return (
      <p className="text-muted-foreground text-sm leading-5">
        {state === "output-available"
          ? "The artifact payload could not be read."
          : "The Director is writing the artifact — its content arrives as it is built."}
      </p>
    );
  }

  const { content, mediaType, summary, title } = artifactData.value;
  const titleText = Option.getOrElse(title, () => "").trim();
  const summaryText = Option.getOrElse(summary, () => "").trim();

  return (
    <div className="space-y-1">
      {titleText.length > 0 && (
        <p className="text-foreground truncate text-sm font-medium">
          {titleText}
        </p>
      )}
      {summaryText.length > 0 && (
        <p className="text-muted-foreground line-clamp-2 text-xs leading-5 break-words">
          {summaryText}
        </p>
      )}
      <p className="text-muted-foreground/70 font-mono text-xs break-all tabular-nums">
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
          artifactToolTitle(
            state,
            artifactHeaderTitle(firstArtifactData),
            Option.isSome(firstArtifactData)
          ),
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
