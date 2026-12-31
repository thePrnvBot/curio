import { wrapLanguageModel } from "ai";
import type { LanguageModelMiddleware } from "ai";

export type WrappableLanguageModel = Parameters<
  typeof wrapLanguageModel
>[0]["model"];

export interface ModelTokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export type ModelUsageListener = (usage: ModelTokenUsage) => void;

interface UsageLike {
  readonly inputTokens: { readonly total?: number | undefined };
  readonly outputTokens: { readonly total?: number | undefined };
}

function reportUsage(usage: UsageLike | undefined, onUsage: ModelUsageListener) {
  if (usage === undefined) {
    return;
  }

  onUsage({
    inputTokens: usage.inputTokens.total ?? 0,
    outputTokens: usage.outputTokens.total ?? 0,
  });
}

/**
 * Captures token usage from both generate and stream calls via AI SDK model
 * middleware, so every model constructed by the composition root feeds the
 * same usage store without touching call sites.
 */
export function withUsageTracking(
  model: WrappableLanguageModel,
  onUsage: ModelUsageListener
) {
  const middleware: LanguageModelMiddleware = {
    specificationVersion: "v4",
    wrapGenerate: async ({ doGenerate }) => {
      const result = await doGenerate();

      reportUsage(result.usage, onUsage);

      return result;
    },
    wrapStream: async ({ doStream }) => {
      const { stream, ...rest } = await doStream();
      let usage: UsageLike | undefined;

      return {
        ...rest,
        stream: stream.pipeThrough(
          new TransformStream({
            flush() {
              reportUsage(usage, onUsage);
            },
            transform(chunk, controller) {
              if (chunk.type === "finish") {
                ({ usage } = chunk);
              }

              controller.enqueue(chunk);
            },
          })
        ),
      };
    },
  };

  return wrapLanguageModel({ middleware, model });
}
