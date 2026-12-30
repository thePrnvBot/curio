import { MessageResponse } from "@curio/ui/components/ai-elements/message";
import type { CSSProperties } from "react";

interface GuidedMarkdownStyle extends CSSProperties {
  readonly "--guided-delay": string;
}

/** Prose stage kept separate so prose-only lessons do not load Shiki. */
export function GuidedMarkdownStage({ source }: { source: string }) {
  const blocks = source
    .split(/\n{2,}/u)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);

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
