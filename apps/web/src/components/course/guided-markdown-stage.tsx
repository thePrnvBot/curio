import type { CSSProperties } from "react";

import { MessageResponse } from "@/components/lazy-markdown";

interface GuidedMarkdownStyle extends CSSProperties {
  readonly "--guided-delay": string;
}

function splitMarkdownBlocks(source: string) {
  const blocks: string[] = [];
  let lines: string[] = [];
  let fenceMarker: string | null = null;

  const flush = () => {
    const block = lines.join("\n").trim();

    if (block !== "") {
      blocks.push(block);
    }

    lines = [];
  };

  for (const line of source.split("\n")) {
    const trimmed = line.trim();

    if (fenceMarker === null) {
      const fenceMatch = /^(?<fence>`{3,}|~{3,})/u.exec(trimmed);

      if (fenceMatch !== null) {
        fenceMarker = fenceMatch.groups?.fence ?? null;
        lines.push(line);
        continue;
      }

      if (trimmed === "") {
        flush();
        continue;
      }

      lines.push(line);
      continue;
    }

    const closingFence = /^(?<fence>`{3,}|~{3,})\s*$/u.exec(trimmed);
    const closeMarker = closingFence?.groups?.fence;
    const fenceCharacter = fenceMarker.charAt(0);

    if (
      closeMarker !== undefined &&
      closeMarker.startsWith(fenceCharacter) &&
      closeMarker.length >= fenceMarker.length
    ) {
      fenceMarker = null;
    }

    lines.push(line);
  }

  flush();

  return blocks;
}

/** Prose stage kept separate so prose-only lessons do not load Shiki. */
export function GuidedMarkdownStage({ source }: { source: string }) {
  const blocks = splitMarkdownBlocks(source);

  if (blocks.length === 0) {
    return (
      <p className="text-muted-foreground py-6 text-sm">
        No notes were provided for this step.
      </p>
    );
  }

  return (
    <div className="space-y-5 text-base leading-8">
      {blocks.map((block, blockIndex) => {
        const blockStyle: GuidedMarkdownStyle = {
          "--guided-delay": `${120 + Math.min(blockIndex * 90, 800)}ms`,
        };

        return (
          <div
            className="animate-guided-block-in"
            key={blockIndex}
            style={blockStyle}
          >
            <MessageResponse>{block}</MessageResponse>
          </div>
        );
      })}
    </div>
  );
}
