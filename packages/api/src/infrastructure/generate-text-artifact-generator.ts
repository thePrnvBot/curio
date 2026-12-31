import { Output, generateText } from "ai";
import type { LanguageModel } from "ai";
import { Effect } from "effect";
import { z } from "zod";

import type { GeneratedArtifactBrief } from "../domain/artifact";
import {
  artifactGuidelineRejection,
  ArtifactGenerationFailed,
  findArtifactGuidelineViolations,
} from "../domain/artifact";
import type { ModelCredentialRequired } from "../domain/model-credential-required";
import {
  ARTIFACT_GENERATION_PROMPT_VERSION,
  ARTIFACT_SCHEMA_VERSION,
} from "../domain/prompt-versions";
import type { ArtifactGeneratorContract } from "../services/artifact-generator";
import {
  CURIO_ARTIFACT_DESIGN_RULES,
  withCurioArtifactBaseline,
} from "../domain/curio-baseline-style";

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
      "The COMPLETE interactive HTML document, ready to render as-is, following the strict .page/.toolbar/live-surface layout and baseline design contract. Keep visible text to a short title and at most one instruction line; everything else must be controls, readouts and live output. Never include markdown prose fences around the content."
    ),
  summary: z
    .string()
    .min(1)
    .max(400)
    .describe("One-or-two-sentence plain-language summary of the artifact"),
});

const GENERATOR_INSTRUCTIONS =
  `You produce one compact, self-contained interactive HTML artifact for the user's request: ` +
  `a tool the user operates with live state — an engineering lab, calculator, simulator, visualizer, ` +
  `editor, data explorer, planner, game or audio/music tool. Choose the form that fits the subject. ` +
  `Include at least one real control and one plain inline script at the end of body that responds to it. ` +
  `Follow the strict layout contract exactly: one .page shell, one short h1, at most one .lede line, ` +
  `one .toolbar, at most one .stage and a live output surface (.stage, .readouts, .trace or .console). ` +
  `Keep visible copy to a short title and at most one instruction line; everything else must be controls, ` +
  `readouts and live output. Use only baseline tokens/primitives — no gradients, shadows, blur, hard-coded ` +
  `colors, external assets, network requests, emoji or extra scripts. Never wrap the content in markdown code fences.

${CURIO_ARTIFACT_DESIGN_RULES}`;

function withBaselineContent(brief: GeneratedArtifactBrief) {
  const generation = {
    promptVersion: ARTIFACT_GENERATION_PROMPT_VERSION,
    schemaVersion: ARTIFACT_SCHEMA_VERSION,
  } as const;

  if (brief.mediaType !== "text/html") {
    return { ...brief, generation };
  }

  return {
    ...brief,
    content: withCurioArtifactBaseline(brief.content),
    generation,
  };
}

export interface GenerateTextArtifactGeneratorConfig {
  readonly resolveChatModel: Effect.Effect<
    LanguageModel,
    ModelCredentialRequired
  >;
}

export function createGenerateTextArtifactGenerator(
  config: GenerateTextArtifactGeneratorConfig
) {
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

              const violations = findArtifactGuidelineViolations(
                generationResult.output.content
              );

              if (violations.length > 0) {
                throw new Error(artifactGuidelineRejection(violations));
              }

              return generationResult.output;
            },
          });

        return withBaselineContent(structuredBrief);
      }),
  } satisfies ArtifactGeneratorContract;
}
