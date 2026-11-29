import { describe, expect, it } from "vitest";

import {
  lessonContentSchema,
  normalizeGuidedFocus,
  toStoredLessonContent,
} from "./lesson-content";

describe("toStoredLessonContent", () => {
  it("keeps the cursor token and shared source on guided code steps", () => {
    const payload = lessonContentSchema.parse({
      code: { language: "typescript", source: "const value = user.name;" },
      kind: "guided-explanation",
      steps: [
        {
          narration: "Read the user name property.",
          visual: {
            focus: {
              cursor: { token: "user.name" },
              lines: [1],
            },
            kind: "code",
          },
        },
        {
          narration: "Store it in the value.",
          visual: {
            focus: { cursor: { column: 7 }, lines: [1] },
            kind: "code",
          },
        },
      ],
    });

    const stored = toStoredLessonContent(payload);
    expect(stored.kind).toBe("guided-explanation");
    if (stored.kind !== "guided-explanation") {
      return;
    }

    expect(stored.steps[0]?.visual.source).toBe("const value = user.name;");
    expect(stored.steps[0]?.visual.language).toBe("typescript");
    expect(stored.steps[0]?.visual.focus?.cursor?.token).toBe("user.name");
    expect(stored.steps[1]?.visual.focus?.cursor?.column).toBe(7);
  });

  it("normalizes focus against the shared excerpt", () => {
    const payload = lessonContentSchema.parse({
      code: { source: "const first = 1;\nconst second = 2;" },
      kind: "guided-explanation",
      steps: [
        {
          narration: "Point at the second line.",
          visual: {
            focus: { cursor: { line: 9, token: "second" }, lines: [9] },
            kind: "code",
          },
        },
        {
          narration: "Point at a token the excerpt lacks.",
          visual: {
            focus: { cursor: { token: "third" }, lines: [1] },
            kind: "code",
          },
        },
      ],
    });

    const stored = toStoredLessonContent(payload);
    if (stored.kind !== "guided-explanation") {
      throw new Error("expected guided explanation");
    }

    // Line 9 does not exist in the shared two-line excerpt, so the focus is
    // dropped whole instead of dimming every line.
    expect(stored.steps[0]?.visual.focus).toBeUndefined();
    // "third" is not in the excerpt: the token is dropped and no cursor
    // remains, but the valid line survives.
    expect(stored.steps[1]?.visual.focus).toEqual({ lines: [1] });
  });
});

describe("normalizeGuidedFocus", () => {
  const source = "const first = 1;\nconst second = 2;";

  it("returns nothing when there is no focus", () => {
    expect(normalizeGuidedFocus(undefined, source)).toBeUndefined();
  });

  it("drops lines outside the excerpt and keeps the valid ones sorted", () => {
    expect(normalizeGuidedFocus({ lines: [2, 1, 2, 7] }, source)).toEqual({
      lines: [1, 2],
    });
  });

  it("drops focus entirely when every line is out of range", () => {
    expect(normalizeGuidedFocus({ lines: [5] }, source)).toBeUndefined();
  });

  it("clamps the cursor to a real line and column", () => {
    const focus = normalizeGuidedFocus(
      { cursor: { column: 400, line: 9 }, lines: [1] },
      source
    );

    expect(focus?.cursor?.line).toBe(2);
    expect(focus?.cursor?.column).toBe(18);
  });

  it("drops a token the excerpt does not contain", () => {
    const focus = normalizeGuidedFocus(
      { cursor: { token: "missing" }, lines: [1] },
      source
    );

    expect(focus).toEqual({ lines: [1] });
  });

  it("matches tokens case-insensitively, as the player does", () => {
    const focus = normalizeGuidedFocus(
      { cursor: { token: "SECOND" }, lines: [2] },
      source
    );

    expect(focus?.cursor?.token).toBe("SECOND");
  });

  it("drops a cursor that names only a line", () => {
    expect(
      normalizeGuidedFocus({ cursor: { line: 2 }, lines: [2] }, source)
    ).toEqual({ lines: [2] });
  });

  it("clamps an authored length to the line", () => {
    const focus = normalizeGuidedFocus(
      { cursor: { column: 1, length: 999 }, lines: [1] },
      source
    );

    expect(focus?.cursor?.length).toBe(16);
  });
});
