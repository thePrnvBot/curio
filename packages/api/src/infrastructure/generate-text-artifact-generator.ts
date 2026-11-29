import { Output, generateText } from "ai";
import type { LanguageModel } from "ai";
import { Effect } from "effect";
import { z } from "zod";

import type { GeneratedArtifactBrief } from "../domain/artifact";
import { ArtifactGenerationFailed } from "../domain/artifact";
import type { ModelCredentialRequired } from "../domain/model-settings";
import type { ArtifactGeneratorContract } from "../services/artifact-generator";
import {
  CURIO_ARTIFACT_DESIGN_RULES,
  withCurioArtifactBaseline,
} from "./curio-baseline-style";

const ARTIFACT_BRIEF_SCHEMA = z.object({
  title: z
    .string()
    .min(1)
    .max(120)
    .describe("Human-facing artifact title, in Title Case"),
  filename: z
    .string()
    .min(1)
    .max(200)
    .describe(
      "Entry filename with a lowercase .html extension, e.g. lab.html, tuner.html, simulator.html"
    ),
  mediaType: z
    .literal("text/html")
    .describe("Artifacts are always self-contained interactive HTML"),
  content: z
    .string()
    .min(1)
    .max(
      60_000,
      "The artifact document is too large. Build a compact, self-contained page — at most 60,000 characters — with no inlined images, fonts or datasets."
    )
    .describe(
      "The COMPLETE interactive HTML document, ready to render as-is. Keep visible text to a short title and at most one instruction line; everything else must be controls, readouts and live output. Never include markdown prose fences around the content."
    ),
  summary: z
    .string()
    .min(1)
    .max(400)
    .describe("One-or-two-sentence plain-language summary of the artifact"),
});

const GENERATOR_INSTRUCTIONS =
  `You produce one compact, self-contained interactive HTML artifact for the user's request: ` +
  `a tool they can operate, such as an engineering lab, calculator, simulator, visualizer or audio demo. ` +
  `Include at least one real control and a script that responds to it. Keep visible copy to a short title ` +
  `and at most one instruction line; everything else must be controls, readouts and live output. ` +
  `Never wrap the content in markdown code fences.

${CURIO_ARTIFACT_DESIGN_RULES}`;

/** The baseline stylesheet is guaranteed on HTML regardless of the model. */
function withBaselineContent(
  brief: GeneratedArtifactBrief
): GeneratedArtifactBrief {
  if (brief.mediaType !== "text/html") {
    return brief;
  }
  return { ...brief, content: withCurioArtifactBaseline(brief.content) };
}

export interface GenerateTextArtifactGeneratorConfig {
  readonly resolveChatModel: Effect.Effect<
    LanguageModel,
    ModelCredentialRequired
  >;
}

export function createGenerateTextArtifactGenerator(
  config: GenerateTextArtifactGeneratorConfig
): ArtifactGeneratorContract {
  return {
    generateArtifact: ({ prompt }: { prompt: string }) =>
      Effect.gen(function* generateArtifactBrief() {
        const model = yield* config.resolveChatModel.pipe(
          Effect.catchTag("ModelCredentialRequired", (credentialFailure) =>
            Effect.fail(
              new ArtifactGenerationFailed({
                cause: credentialFailure,
                prompt,
              })
            )
          )
        );
        const structuredBrief: GeneratedArtifactBrief =
          yield* Effect.tryPromise({
            catch: (cause: unknown) =>
              new ArtifactGenerationFailed({ cause, prompt }),
            try: async () => {
              const generationResult = await generateText({
                instructions: GENERATOR_INSTRUCTIONS,
                model,
                output: Output.object({
                  description: "A complete, publish-ready artifact file.",
                  name: "ArtifactBrief",
                  schema: ARTIFACT_BRIEF_SCHEMA,
                }),
                prompt: `Create an artifact brief for this request:\n\n${prompt}`,
              });
              return generationResult.output;
            },
          });
        return withBaselineContent(structuredBrief);
      }),
  };
}
