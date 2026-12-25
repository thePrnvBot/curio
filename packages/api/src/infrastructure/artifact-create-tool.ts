import { tool } from "ai";
import type { ToolSet } from "ai";
import { z } from "zod";

import {
  BLOCKING_DIALOG_REJECTION,
  countArtifactClassUsage,
  findBlockingDialogCalls,
  findUnnamedControls,
  guessMediaTypeFromFilename,
  isInteractiveArtifactHtml,
  MAX_ARTIFACT_BUTTONS,
  MAX_ARTIFACT_CARDS,
  MAX_ARTIFACT_COPY_CHARACTERS,
  unnamedControlsRejection,
  visibleArtifactText,
} from "../domain/artifact";

export const CREATE_ARTIFACT_TOOL_NAME = "create_artifact";

// Keep these input limits aligned with the generated artifact brief schema.
const MAX_ARTIFACT_CONTENT_CHARACTERS = 60_000;
const MAX_ARTIFACT_FILENAME_CHARACTERS = 200;
const MAX_ARTIFACT_TITLE_CHARACTERS = 120;

/**
 * Creates a compact interactive artifact in the conversation. The content is
 * the tool's input, which the transcript persists and renders in a sandboxed
 * frame; nothing leaves the app and no external service is involved.
 */
export function createArtifactTool(): ToolSet {
  return {
    [CREATE_ARTIFACT_TOOL_NAME]: tool({
      description:
        "Create a compact, interactive artifact: a self-contained HTML tool such as an engineering lab, calculator, simulator, visualizer, game or audio/music demo. " +
        "It must respond to input and contain only a short title, one instruction line, controls, readouts and live output. " +
        "Build an instrument, not a dashboard: no card grids or rows of identical buttons. " +
        "Prefer expressive controls that fit the idea — dials, key grids, pads or direct-manipulation canvases — over a wall of sliders. " +
        "Give every control an accessible name (inner text, a label, or aria-label), and never call alert(), confirm() or prompt(): the sandbox blocks dialogs, so report outcomes inline. " +
        "After this tool succeeds, keep your reply to one short sentence or none; do not summarise or explain the artifact. " +
        "Do not create documents, articles, landing pages, static images or SVG-only files. " +
        "The chat renders the artifact as an interactive card below your message, so do not include a link to it.",
      execute: ({ content, filename, mediaType, title }) => {
        const resolvedMediaType =
          mediaType ?? guessMediaTypeFromFilename(filename) ?? "text/html";

        if (resolvedMediaType !== "text/html") {
          throw new Error(
            "Artifacts must be interactive HTML. Do not publish Markdown, SVG-only files, images or documents; answer in chat instead."
          );
        }
        if (!isInteractiveArtifactHtml(content)) {
          throw new Error(
            "Artifacts must be interactive: include at least one real control (input, button, select, textarea or canvas) and a script that responds to it."
          );
        }
        if (findBlockingDialogCalls(content).length > 0) {
          throw new Error(BLOCKING_DIALOG_REJECTION);
        }
        const unnamedControls = findUnnamedControls(content);
        if (unnamedControls.length > 0) {
          throw new Error(unnamedControlsRejection(unnamedControls));
        }
        const cardCount = countArtifactClassUsage(content, "card");
        if (cardCount > MAX_ARTIFACT_CARDS) {
          throw new Error(
            `Artifacts should feel like an instrument, not a card gallery: found ${cardCount} cards. Put the live surface in one .stage, controls in a .toolbar, and reserve .card for at most two genuinely separate clusters.`
          );
        }
        const buttonCount = countArtifactClassUsage(content, "btn");
        if (buttonCount > MAX_ARTIFACT_BUTTONS) {
          throw new Error(
            `Artifacts should not be a wall of identical buttons: found ${buttonCount} .btn buttons. Use .keys, .pads, .dial, .switch or .segment for values, and reserve .btn for actions such as start, stop and reset.`
          );
        }
        const copyLength = visibleArtifactText(content).length;
        if (copyLength > MAX_ARTIFACT_COPY_CHARACTERS) {
          throw new Error(
            `Artifacts must stay interactive, not explanatory: visible copy is ${copyLength} characters. Keep a short title and at most one instruction line, and move meaning into labels and live output.`
          );
        }

        return {
          artifact: {
            filename,
            mediaType: resolvedMediaType,
            title,
          },
        };
      },
      inputSchema: z.object({
        content: z
          .string()
          .min(1)
          .max(
            MAX_ARTIFACT_CONTENT_CHARACTERS,
            "The artifact document is too large. Build a compact, self-contained page — at most 60,000 characters — with no inlined images, fonts or datasets."
          )
          .describe(
            "The complete interactive HTML document. Keep visible text to a short title and at most one instruction line."
          ),
        filename: z
          .string()
          .min(1)
          .max(MAX_ARTIFACT_FILENAME_CHARACTERS)
          .describe(
            "Entry filename, e.g. lab.html, tuner.html, simulator.html"
          ),
        mediaType: z
          .string()
          .optional()
          .describe("Optional IANA media type; only text/html is accepted"),
        title: z
          .string()
          .min(1)
          .max(MAX_ARTIFACT_TITLE_CHARACTERS)
          .describe("Human-facing artifact title"),
      }),
    }),
  };
}
