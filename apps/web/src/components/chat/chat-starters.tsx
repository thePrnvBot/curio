import { ConversationEmptyState } from "@curio/ui/components/ai-elements/conversation";
import { ArrowUpRightIcon, SparklesIcon } from "lucide-react";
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
    <>
      <ConversationEmptyState
        className="min-h-[50vh] flex-1"
        description="Type a message below to get started."
        icon={<SparklesIcon className="size-6" />}
        title="What do you want to learn?"
      />
      {!isStreaming && (
        <div className="mx-auto grid w-full max-w-2xl gap-2 px-2 sm:grid-cols-2">
          {starterSuggestions.map((suggestion) => (
            <button
              className="group border-border bg-card hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-ring text-muted-foreground hover:text-foreground flex items-start justify-between gap-3 rounded-lg border px-3.5 py-3 text-left text-sm leading-5 transition duration-150 focus-visible:ring-2 focus-visible:outline-none"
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
                className="text-muted-foreground/60 group-hover:text-foreground mt-0.5 size-3.5 shrink-0 transition-colors"
              />
            </button>
          ))}
        </div>
      )}
    </>
  );
}
