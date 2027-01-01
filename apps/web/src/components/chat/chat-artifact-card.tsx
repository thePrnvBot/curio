import { Option } from "effect";

import type { ArtifactUIData } from "@/utils/ui-messages";

import { ArtifactPreviewer } from "./chat-artifact-preview";

/**
 * The bordered inline artifact card shown inside the transcript: a title
 * strip (only when the artifact named itself), the content preview, and the
 * Director's one-line summary underneath.
 */
export function ArtifactInlineView({ data }: { data: ArtifactUIData }) {
  const title = Option.getOrElse(data.title, () => "");
  const summary = Option.getOrElse(data.summary, () => "");

  return (
    <div className="surface-card mx-auto w-full max-w-3xl min-w-0 overflow-hidden">
      {title.trim().length > 0 && (
        <div className="bg-muted/40 text-foreground flex min-w-0 items-center justify-between gap-2 border-b px-3.5 py-2 text-base leading-snug font-medium">
          <span className="min-w-0 truncate">{title}</span>
        </div>
      )}
      <div className="min-w-0 p-2.5">
        <ArtifactPreviewer data={data} />
      </div>
      {summary.trim().length > 0 && (
        <p className="text-muted-foreground border-t px-3.5 py-2.5 text-xs leading-relaxed break-words">
          {summary}
        </p>
      )}
    </div>
  );
}
