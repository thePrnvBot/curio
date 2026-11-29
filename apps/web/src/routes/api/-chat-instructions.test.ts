import { MAX_CUSTOM_INSTRUCTIONS_LENGTH } from "@curio/api/domain/learning-preferences";
import { CURIO_ARTIFACT_DESIGN_RULES } from "@curio/api/infrastructure/curio-baseline-style";
import { describe, expect, it } from "vitest";

import {
  buildChatInstructions,
  CHAT_BASE_INSTRUCTIONS,
} from "./-chat-instructions";

describe("buildChatInstructions", () => {
  it("uses the base instructions when no preferences are saved", () => {
    expect(buildChatInstructions({ customInstructions: null })).toBe(
      CHAT_BASE_INSTRUCTIONS
    );
    expect(buildChatInstructions({ customInstructions: "   " })).toBe(
      CHAT_BASE_INSTRUCTIONS
    );
    expect(buildChatInstructions({})).toBe(CHAT_BASE_INSTRUCTIONS);
  });

  it("appends trimmed preferences inside the learner block", () => {
    const result = buildChatInstructions({
      customInstructions: "  Use analogies.   Quiz me often.  ",
    });
    expect(result).toContain(CHAT_BASE_INSTRUCTIONS);
    expect(result).toContain(
      "<learner_preferences>\nUse analogies.   Quiz me often.\n</learner_preferences>"
    );
  });

  it("gives the Director the artifact design contract", () => {
    expect(CHAT_BASE_INSTRUCTIONS).toContain(CURIO_ARTIFACT_DESIGN_RULES);
  });

  it("keeps the text after an artifact very short", () => {
    expect(CHAT_BASE_INSTRUCTIONS).toContain(
      "reply with at most one short sentence or nothing at all"
    );
    expect(CHAT_BASE_INSTRUCTIONS).toContain(
      "do not describe, summarise, list the controls, or explain how to use the artifact"
    );
  });

  it("caps preferences at the settings limit", () => {
    const tooLong = "a".repeat(MAX_CUSTOM_INSTRUCTIONS_LENGTH + 50);
    const result = buildChatInstructions({ customInstructions: tooLong });
    expect(result).toContain("a".repeat(MAX_CUSTOM_INSTRUCTIONS_LENGTH));
    expect(result).not.toContain(
      "a".repeat(MAX_CUSTOM_INSTRUCTIONS_LENGTH + 1)
    );
  });

  it("says nothing about module kinds when every kind is enabled", () => {
    expect(buildChatInstructions({})).not.toContain(
      "COURSE MODULES THE LEARNER ALLOWED"
    );
    expect(
      buildChatInstructions({
        moduleKinds: [
          "video",
          "cards",
          "animation",
          "recap",
          "guided-explanation",
        ],
      })
    ).not.toContain("COURSE MODULES THE LEARNER ALLOWED");
  });

  it("names only the allowed module kinds and blocks the rest", () => {
    const result = buildChatInstructions({ moduleKinds: ["cards", "recap"] });

    expect(result).toContain("COURSE MODULES THE LEARNER ALLOWED");
    expect(result).toContain("'cards'");
    expect(result).toContain("'recap'");
    expect(result).toContain("video, animation, guided-explanation");
    // Video search tools are dropped from the toolset too; the prompt says so.
    expect(result).toContain("Do not call find_video or verify_video");
  });

  it("keeps a restricted module set ahead of learner preferences", () => {
    const result = buildChatInstructions({
      customInstructions: "Prefer analogies.",
      moduleKinds: ["guided-explanation"],
    });
    expect(result.indexOf("COURSE MODULES THE LEARNER ALLOWED")).toBeLessThan(
      result.indexOf("<learner_preferences>")
    );
  });
});
