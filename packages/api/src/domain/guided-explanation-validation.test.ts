import type { GuidedExplanationLessonContent } from "@curio/db/schema/course";
import { describe, expect, it } from "vitest";

import { validateGuidedExplanation } from "./guided-explanation-validation";

function lesson(
  steps: GuidedExplanationLessonContent["steps"]
): GuidedExplanationLessonContent {
  return { kind: "guided-explanation", steps };
}

function codeStep(
  source: string,
  options: {
    readonly lines?: readonly number[];
    readonly token?: string;
    readonly narration?: string;
  } = {}
) {
  return {
    narration: options.narration ?? "Here the value flows into the result.",
    visual: {
      focus: {
        cursor:
          options.token === undefined ? undefined : { token: options.token },
        lines: options.lines ?? [1],
      },
      kind: "code" as const,
      source,
    },
  } satisfies GuidedExplanationLessonContent["steps"][number];
}

const SOUND = lesson([
  codeStep("const total = price * quantity;\nreturn total;"),
  codeStep("return total;", { narration: "Finally we return the total." }),
]);

describe("validateGuidedExplanation", () => {
  it("returns nothing for a usable lesson", () => {
    expect(validateGuidedExplanation(SOUND)).toEqual([]);
  });

  it("flags a lesson without enough steps", () => {
    const issues = validateGuidedExplanation(lesson([codeStep("x = 1;")]));

    expect(issues.map((issue) => issue.code)).toContain("too-few-steps");
  });

  it("flags empty narration and a missing visual", () => {
    const issues = validateGuidedExplanation(
      lesson([
        {
          narration: "   ",
          visual: { kind: "code", source: "(empty)" },
        },
        {
          narration: "This step has no visual source at all.",
          visual: { kind: "markdown", source: "  " },
        },
      ])
    );

    expect(issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["empty-narration", "missing-source"])
    );
  });

  it("flags code without focus lines", () => {
    const issues = validateGuidedExplanation(
      lesson([
        { narration: "One.", visual: { kind: "code", source: "a = 1;" } },
        { narration: "Two.", visual: { kind: "code", source: "a = 2;" } },
      ])
    );

    expect(issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["missing-code-focus"])
    );
  });

  it("flags focus lines past the end of the excerpt", () => {
    const issues = validateGuidedExplanation(
      lesson([
        codeStep("a = 1;\nb = 2;", { lines: [1, 9] }),
        codeStep("a = 1;\nb = 2;", { lines: [2] }),
      ])
    );

    const issue = issues.find(
      (candidate) => candidate.code === "focus-line-out-of-range"
    );
    expect(issue?.stepIndex).toBe(0);
    expect(issue?.detail).toContain("9");
  });

  it("flags a cursor token that is not in the excerpt", () => {
    const issues = validateGuidedExplanation(
      lesson([
        codeStep("const value = 1;", { token: "missingToken" }),
        codeStep("const value = 1;", { token: "value" }),
      ])
    );

    expect(issues.map((issue) => issue.code)).toContain(
      "cursor-token-not-found"
    );
  });

  it("accepts a cursor token written in different case, as the player does", () => {
    const issues = validateGuidedExplanation(
      lesson([
        codeStep("const total = 1;", { token: "TOTAL" }),
        codeStep("const total = 1;", { token: "total" }),
      ])
    );

    expect(issues.map((issue) => issue.code)).not.toContain(
      "cursor-token-not-found"
    );
  });

  it("flags a visual that repeats a long narration line", () => {
    const repeated = "the compiler reports the missing property before runtime";
    const issues = validateGuidedExplanation(
      lesson([
        {
          narration: `Notice that ${repeated} for this case.`,
          visual: { kind: "markdown", source: repeated },
        },
        {
          narration: "Another beat about the state machine.",
          visual: { kind: "markdown", source: "| state | meaning |" },
        },
      ])
    );

    expect(issues.map((issue) => issue.code)).toContain(
      "visual-repeats-narration"
    );
  });

  it("ignores code-only fields on a markdown visual", () => {
    const issues = validateGuidedExplanation(
      lesson([
        {
          narration: "Notes on the trade-offs.",
          visual: {
            focus: { lines: [99] },
            kind: "markdown",
            source: "| option | cost |\n| --- | --- |",
          },
        },
        {
          narration: "Second note.",
          visual: { kind: "markdown", source: "Another table." },
        },
      ])
    );

    expect(issues).toEqual([]);
  });

  it("reports the step index for every step-level issue", () => {
    const issues = validateGuidedExplanation(
      lesson([
        codeStep("a = 1;"),
        {
          narration: "",
          visual: { kind: "code", source: "b = 2;" },
        },
      ])
    );

    expect(issues.every((issue) => issue.stepIndex === 1)).toBe(true);
  });
});
