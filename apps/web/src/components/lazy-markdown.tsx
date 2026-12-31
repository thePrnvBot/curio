import type { MessageResponseProps } from "@curio/ui/components/ai-elements/message-response";
import type { ReasoningContentProps } from "@curio/ui/components/ai-elements/reasoning-content";
import { lazy, Suspense } from "react";
import type { ReactNode } from "react";

const LazyMessageResponse = lazy(async () => {
  const module = await import(
    "@curio/ui/components/ai-elements/message-response"
  );

  return { default: module.MessageResponse };
});

const LazyReasoningContent = lazy(async () => {
  const module = await import(
    "@curio/ui/components/ai-elements/reasoning-content"
  );

  return { default: module.ReasoningContent };
});

function plainTextFallback(children: ReactNode) {
  return <div className="whitespace-pre-wrap">{children}</div>;
}

/**
 * Markdown rendering pulls Streamdown, Shiki and KaTeX (~160 KB gzip). Keep
 * that stack out of the initial chat bundle and load it when content exists.
 */
export function MessageResponse(props: MessageResponseProps) {
  return (
    <Suspense fallback={plainTextFallback(props.children)}>
      <LazyMessageResponse {...props} />
    </Suspense>
  );
}

export function ReasoningContent(props: ReasoningContentProps) {
  return (
    <Suspense fallback={plainTextFallback(props.children)}>
      <LazyReasoningContent {...props} />
    </Suspense>
  );
}
