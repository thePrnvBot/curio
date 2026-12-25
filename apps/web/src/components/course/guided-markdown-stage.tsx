import { MessageResponse } from "@curio/ui/components/ai-elements/message";
import type { CSSProperties, ReactElement } from "react";

/** Prose stage kept separate so prose-only lessons do not load Shiki. */
export function GuidedMarkdownStage({
  source,
}: {
  source: string;
}): ReactElement {
  const blocks = source
    .split(/\n{2,}/u)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);

  return (
    <div className="space-y-5 text-[16px] leading-8">
      {blocks.map((block, blockIndex) => (
        <div
          className="animate-guided-block-in"
          key={blockIndex}
          style={
            {
              "--guided-delay": `${120 + Math.min(blockIndex * 90, 800)}ms`,
            } as CSSProperties
          }
        >
          <MessageResponse>{block}</MessageResponse>
        </div>
      ))}
    </div>
  );
}
