import { RabbitIcon } from "lucide-react";

import type { RabbitHolePromptView } from "@/utils/rabbit-hole-prompt";

/** Compact stand-in for the digest prompt sent back to the Director. */
export function RabbitHolePromptNote({
  prompt,
}: {
  readonly prompt: RabbitHolePromptView;
}) {
  return (
    <div className="bg-muted/40 w-full max-w-2xl min-w-0 rounded-xl border p-3">
      <div className="flex items-center gap-2 text-base font-medium">
        <RabbitIcon aria-hidden="true" className="size-3.5 shrink-0" />
        Rabbit Hole ·{" "}
        {prompt.target === "course" ? "Build a course" : "Recap notes"}
      </div>
      {prompt.takeaways !== "" && (
        <p className="mt-1.5 text-sm leading-relaxed break-words whitespace-pre-wrap">
          <span className="text-muted-foreground">Focus:</span>{" "}
          {prompt.takeaways}
        </p>
      )}
      <details className="mt-1.5">
        <summary className="text-muted-foreground hover:text-foreground focus-visible:ring-ring cursor-pointer rounded-sm text-sm select-none focus-visible:ring-2 focus-visible:outline-none">
          Session digest
        </summary>
        <pre className="text-muted-foreground mt-1.5 max-h-56 overflow-auto text-sm leading-relaxed break-words whitespace-pre-wrap">
          {prompt.digest}
        </pre>
      </details>
    </div>
  );
}
