import { describe, expect, it } from "vitest";

import type { WizardState } from "./chat-questions-state";
import {
  SKIPPED_ANSWER_TEXT,
  emptyWizardAnswers,
  formatWizardAnswers,
  wizardReducer,
} from "./chat-questions-state";

const pendingQuestions = {
  intro: "Please answer:",
  questions: [
    { question: "Favorite color?", options: ["Red", "Blue"] },
    { question: "Favorite shape?", options: ["Circle", "Square"] },
  ],
};

function answeringState(
  currentStep: number
): Extract<WizardState, { kind: "answering" }> {
  return { kind: "answering", currentStep, ...emptyWizardAnswers() };
}

describe("wizardReducer", () => {
  it("advances to the next step on pick", () => {
    const next = wizardReducer(
      answeringState(0),
      { type: "pick", optionIndex: 1 },
      2
    );
    expect(next).toEqual({
      kind: "answering",
      currentStep: 1,
      picks: new Map([[0, 1]]),
      freeTexts: new Map(),
      skipped: new Set(),
    });
  });

  it("submits when the last question is answered", () => {
    const state: WizardState = {
      kind: "answering",
      currentStep: 1,
      picks: new Map([[0, 0]]),
      freeTexts: new Map(),
      skipped: new Set(),
    };
    const next = wizardReducer(state, { type: "pick", optionIndex: 1 }, 2);
    expect(next).toEqual({
      kind: "submitted",
      picks: new Map([
        [0, 0],
        [1, 1],
      ]),
      freeTexts: new Map(),
      skipped: new Set(),
    });
  });

  it("advances on a free-text answer, trimming whitespace", () => {
    const next = wizardReducer(
      answeringState(0),
      { type: "answer-free-text", text: "  Green  " },
      2
    );
    expect(next).toEqual({
      kind: "answering",
      currentStep: 1,
      picks: new Map(),
      freeTexts: new Map([[0, "Green"]]),
      skipped: new Set(),
    });
  });

  it("ignores a blank free-text answer", () => {
    const state = answeringState(0);
    expect(
      wizardReducer(state, { type: "answer-free-text", text: "   " }, 2)
    ).toBe(state);
  });

  it("a free-text answer replaces a pick made on the same step", () => {
    const state: WizardState = {
      kind: "answering",
      currentStep: 1,
      picks: new Map([
        [0, 0],
        [1, 1],
      ]),
      freeTexts: new Map(),
      skipped: new Set(),
    };
    const next = wizardReducer(
      state,
      { type: "answer-free-text", text: "Hexagon" },
      2
    );
    expect(next.kind).toBe("submitted");
    if (next.kind === "submitted") {
      expect(next.picks.has(1)).toBe(false);
      expect(next.freeTexts.get(1)).toBe("Hexagon");
      expect(next.picks.get(0)).toBe(0);
    }
  });

  it("skipping advances and records the skip", () => {
    const next = wizardReducer(answeringState(0), { type: "skip" }, 2);
    expect(next).toEqual({
      kind: "answering",
      currentStep: 1,
      picks: new Map(),
      freeTexts: new Map(),
      skipped: new Set([0]),
    });
  });

  it("a pick replaces a skip recorded on the same step", () => {
    const state: WizardState = {
      kind: "answering",
      currentStep: 1,
      picks: new Map(),
      freeTexts: new Map(),
      skipped: new Set([0, 1]),
    };
    const next = wizardReducer(state, { type: "pick", optionIndex: 0 }, 2);
    expect(next.kind).toBe("submitted");
    if (next.kind === "submitted") {
      expect(next.skipped.has(1)).toBe(false);
      expect(next.skipped.has(0)).toBe(true);
      expect(next.picks.get(1)).toBe(0);
    }
  });

  it("goes back to the previous step keeping recorded answers", () => {
    const state: WizardState = {
      kind: "answering",
      currentStep: 1,
      picks: new Map([[0, 0]]),
      freeTexts: new Map(),
      skipped: new Set(),
    };
    const next = wizardReducer(state, { type: "back" }, 2);
    expect(next).toEqual({
      kind: "answering",
      currentStep: 0,
      picks: new Map([[0, 0]]),
      freeTexts: new Map(),
      skipped: new Set(),
    });
  });

  it("does not go back past the first step", () => {
    const next = wizardReducer(answeringState(0), { type: "back" }, 2);
    expect(next).toEqual({
      kind: "answering",
      currentStep: 0,
      picks: new Map(),
      freeTexts: new Map(),
      skipped: new Set(),
    });
  });

  it("resets from submitted to answering", () => {
    const state: WizardState = {
      kind: "submitted",
      picks: new Map([[0, 0]]),
      freeTexts: new Map(),
      skipped: new Set(),
    };
    const next = wizardReducer(state, { type: "reset" }, 2);
    expect(next).toEqual({
      kind: "answering",
      currentStep: 0,
      picks: new Map(),
      freeTexts: new Map(),
      skipped: new Set(),
    });
  });

  it("ignores answering actions after submission", () => {
    const state: WizardState = {
      kind: "submitted",
      picks: new Map([[0, 0]]),
      freeTexts: new Map(),
      skipped: new Set(),
    };
    expect(wizardReducer(state, { type: "pick", optionIndex: 1 }, 2)).toBe(
      state
    );
    expect(wizardReducer(state, { type: "skip" }, 2)).toBe(state);
    expect(
      wizardReducer(state, { type: "answer-free-text", text: "Green" }, 2)
    ).toBe(state);
    expect(wizardReducer(state, { type: "back" }, 2)).toBe(state);
  });
});

describe("formatWizardAnswers", () => {
  it("formats picks, free text and skips in question order", () => {
    const text = formatWizardAnswers(pendingQuestions, {
      picks: new Map([[0, 1]]),
      freeTexts: new Map([[1, "Hexagon"]]),
      skipped: new Set(),
    });
    expect(text).toBe(
      "Please answer:\n- Favorite color?: Blue\n- Favorite shape?: Hexagon"
    );
  });

  it("renders skipped questions with the skip label", () => {
    const text = formatWizardAnswers(pendingQuestions, {
      picks: new Map(),
      freeTexts: new Map(),
      skipped: new Set([0, 1]),
    });
    expect(text).toBe(
      `Please answer:\n- Favorite color?: ${SKIPPED_ANSWER_TEXT}\n- Favorite shape?: ${SKIPPED_ANSWER_TEXT}`
    );
  });

  it("prefers a pick over a free answer recorded on the same step", () => {
    const text = formatWizardAnswers(pendingQuestions, {
      picks: new Map([[0, 0]]),
      freeTexts: new Map([[0, "Green"]]),
      skipped: new Set(),
    });
    expect(text).toContain("- Favorite color?: Red");
  });

  it("leaves a never-answered question blank", () => {
    const text = formatWizardAnswers(pendingQuestions, emptyWizardAnswers());
    expect(text).toBe(
      "Please answer:\n- Favorite color?: \n- Favorite shape?: "
    );
  });
});
