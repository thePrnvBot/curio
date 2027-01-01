import { ArrowUpRightIcon } from "lucide-react";
import { useMemo } from "react";

import { playInteractionCue } from "@/utils/sound";

const STARTER_SUGGESTIONS_POOL = [
  "Explain photosynthesis with a simple visual",
  "Teach me SQL joins with a tiny example",
  "Quiz me on the causes of the French Revolution",
  "Build an interactive wave-interference lab",
  "Show compound interest with a visual I can adjust",
  "Teach me regular expressions with short puzzles",
  "Compare Stoic ideas with a real-life decision",
  "Explain black holes step by step",
  "Teach me music theory by ear",
  "Explain neural networks without heavy jargon",
  "Make an interactive model of supply and demand",
  "Help me understand how vaccines train the immune system",
] as const;

const STARTER_SUGGESTION_COUNT = 4;

function starterSuggestionsForRotation(
  rotation: number,
  count: number = STARTER_SUGGESTION_COUNT
) {
  const poolLength = STARTER_SUGGESTIONS_POOL.length;
  const offset = ((rotation % poolLength) + poolLength) % poolLength;
  const suggestions: string[] = [];

  for (let index = 0; index < Math.min(count, poolLength); index += 1) {
    const suggestion = STARTER_SUGGESTIONS_POOL[(offset + index) % poolLength];

    if (suggestion !== undefined) {
      suggestions.push(suggestion);
    }
  }

  return suggestions;
}

function starterSuggestionsForChat(chatId: string) {
  let hash = 0;

  for (let index = 0; index < chatId.length; index += 1) {
    const codePoint = chatId.codePointAt(index) ?? 0;
    hash = (hash * 31 + codePoint) % 2_147_483_647;
  }

  return starterSuggestionsForRotation(hash % STARTER_SUGGESTIONS_POOL.length);
}

export function ChatStarterState({
  chatId,
  isStreaming,
  onSendSuggestion,
}: {
  readonly chatId: string;
  readonly isStreaming: boolean;
  readonly onSendSuggestion: (suggestion: string) => void;
}) {
  const starterSuggestions = useMemo(
    () => starterSuggestionsForChat(chatId),
    [chatId]
  );

  return (
    <div className="mx-auto flex min-h-[52vh] w-full max-w-2xl flex-1 flex-col justify-center px-1 py-6">
      <h1 className="text-3xl leading-tight font-medium tracking-tight text-balance sm:text-5xl">
        What would you like to understand tonight?
      </h1>
      <p className="text-muted-foreground mt-3 max-w-md text-sm leading-6">
        Ask a question and the Director builds the course around it.
      </p>
      {!isStreaming && (
        <div className="mt-9">
          <p className="text-muted-foreground text-xs font-medium">
            Or start from a thread
          </p>
          <div className="border-border mt-2 border-t">
            {starterSuggestions.map((suggestion) => (
              <button
                className="group border-border focus-visible:ring-ring text-foreground hover:text-primary flex w-full items-center justify-between gap-6 border-b py-3.5 text-left text-base leading-snug font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
                key={suggestion}
                onClick={() => {
                  playInteractionCue("tap", { emphasis: "subtle" });
                  onSendSuggestion(suggestion);
                }}
                type="button"
              >
                <span className="text-pretty">{suggestion}</span>
                <ArrowUpRightIcon
                  aria-hidden="true"
                  className="text-muted-foreground group-hover:text-primary size-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none"
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
