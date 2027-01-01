import type { MessageResponseProps } from "@curio/ui/components/ai-elements/message-response";
import type { ReasoningContentProps } from "@curio/ui/components/ai-elements/reasoning-content";
import { cn } from "@curio/ui/lib/utils";
import { lazy, Suspense } from "react";
import type { ReactNode } from "react";

const LazyMessageResponse = lazy(async () => {
  const module =
    await import("@curio/ui/components/ai-elements/message-response");

  return { default: module.MessageResponse };
});

const LazyReasoningContent = lazy(async () => {
  const module =
    await import("@curio/ui/components/ai-elements/reasoning-content");

  return { default: module.ReasoningContent };
});

function plainTextFallback(children: ReactNode, className?: string) {
  return (
    <div
      className={cn(
        "w-full min-w-0 wrap-anywhere whitespace-pre-wrap",
        className
      )}
    >
      {children}
    </div>
  );
}

/**
 * Markdown rendering pulls Streamdown, Shiki and KaTeX (~160 KB gzip). Keep
 * that stack out of the initial chat bundle and load it when content exists.
 */
export function MessageResponse(props: MessageResponseProps) {
  return (
    <Suspense fallback={plainTextFallback(props.children, props.className)}>
      <LazyMessageResponse {...props} />
    </Suspense>
  );
}

export function ReasoningContent(props: ReasoningContentProps) {
  return (
    <Suspense fallback={null}>
      <LazyReasoningContent {...props} />
    </Suspense>
  );
}
