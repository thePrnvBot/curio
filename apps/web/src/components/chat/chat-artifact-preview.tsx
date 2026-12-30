import { CodeBlock } from "@curio/ui/components/ai-elements/code-block";
import { MessageResponse } from "@curio/ui/components/ai-elements/message";
import { Option } from "effect";

import { toArtifactRenderPlan } from "@/utils/chat-schemas";
import type { ArtifactUIData } from "@/utils/ui-messages";

import { ArtifactHtmlFrame } from "./chat-artifact-frame";


const UNHIGHLIGHTED_LANGUAGE = "text";

export function ArtifactPreviewer({ data }: { data: ArtifactUIData }) {
  const renderPlan = toArtifactRenderPlan(data.mediaType);

  switch (renderPlan.kind) {
    case "embed": {
      return (
        <ArtifactHtmlFrame htmlContent={data.content} title={data.title} />
      );
    }

    case "svg": {
      return (
        <img
          alt={Option.getOrElse(data.title, () => "Artifact preview")}
          className="h-auto max-h-[420px] w-full rounded-md"
          decoding="async"
          loading="lazy"
          src={`data:image/svg+xml;utf8,${encodeURIComponent(data.content)}`}
        />
      );
    }

    case "markdown": {
      return (
        <div className="text-sm">
          <MessageResponse>{data.content}</MessageResponse>
        </div>
      );
    }

    case "code": {
      return <CodeBlock code={data.content} language={renderPlan.language} />;
    }

    case "plain": {
      return (
        <CodeBlock code={data.content} language={UNHIGHLIGHTED_LANGUAGE} />
      );
    }

    default: {
      return (
        <CodeBlock code={data.content} language={UNHIGHLIGHTED_LANGUAGE} />
      );
    }
  }
}
