import { describe, expect, it } from "vitest";

import {
  activeNarrationPosition,
  activeWordIndex,
  narrationWordWeights,
  narrationWords,
} from "./guided-explanation-words";

describe("narrationWords", () => {
  it("splits on whitespace and keeps punctuation with its word", () => {
    expect(narrationWords("First, then the end.")).toEqual([
      "First,",
      "then",
      "the",
      "end.",
    ]);
  });

  it("trims and drops empty entries", () => {
    expect(narrationWords("  spaced   out  ")).toEqual(["spaced", "out"]);
    expect(narrationWords("   ")).toEqual([]);
  });
});

describe("narrationWordWeights", () => {
  it("gives longer words more time than short ones", () => {
    const [short, long] = narrationWordWeights(["a", "identifier"]);
    expect(short).toBeLessThan(long ?? 0);
  });

  it("buys a pause for sentence and clause punctuation", () => {
    const [bare, comma, period] = narrationWordWeights([
      "stop",
      "stop,",
      "stop.",
    ]);
    expect(comma).toBeGreaterThan(bare ?? 0);
    expect(period).toBeGreaterThan(comma ?? 0);
  });

  it("keeps a minimum share for punctuation-only words", () => {
    expect(narrationWordWeights(["-"])).toEqual([1]);
  });

  it("ignores punctuation when measuring the spoken length", () => {
    expect(narrationWordWeights(["user.name;"])).toEqual([10.5]);
  });
});

describe("activeWordIndex", () => {
  const words = ["the", "middle", "end"];

  it("starts on the first word", () => {
    expect(activeWordIndex(words, 0)).toBe(0);
  });

  it("finishes on the last word", () => {
    expect(activeWordIndex(words, 1)).toBe(words.length - 1);
  });

  it("clamps out-of-range and non-finite fractions", () => {
    expect(activeWordIndex(words, -4)).toBe(0);
    expect(activeWordIndex(words, 12)).toBe(words.length - 1);
    expect(activeWordIndex(words, Number.NaN)).toBe(0);
  });

  it("never moves backwards as the fraction grows", () => {
    let previous = -1;
    for (let step = 0; step <= 100; step += 1) {
      const index = activeWordIndex(words, step / 100);
      expect(index).toBeGreaterThanOrEqual(previous);
      previous = index;
    }
  });

  it("stays total for an empty sentence", () => {
    expect(activeWordIndex([], 0.5)).toBe(0);
  });
});

describe("activeNarrationPosition", () => {
  const sentences = [
    ["One", "two."],
    ["Three", "four."],
  ];

  it("returns null for a step with no sentences", () => {
    expect(
      activeNarrationPosition({
        progressPercent: 20,
        sentences: [],
        settledSentenceIndex: null,
      })
    ).toBeNull();
  });

  it("reads the first sentence at the start of the step", () => {
    expect(
      activeNarrationPosition({
        progressPercent: 0,
        sentences,
        settledSentenceIndex: null,
      })
    ).toEqual({ sentenceIndex: 0, wordIndex: 0 });
  });

  it("crosses to the next sentence at its boundary", () => {
    expect(
      activeNarrationPosition({
        progressPercent: 50,
        sentences,
        settledSentenceIndex: null,
      })
    ).toEqual({ sentenceIndex: 1, wordIndex: 0 });
  });

  it("ends on the last word of the last sentence", () => {
    const position = activeNarrationPosition({
      progressPercent: 100,
      sentences,
      settledSentenceIndex: null,
    });
    expect(position).toEqual({ sentenceIndex: 1, wordIndex: 1 });
  });

  it("walks forward through every word as progress grows", () => {
    const visited: string[] = [];
    for (let step = 0; step <= 100; step += 5) {
      const position = activeNarrationPosition({
        progressPercent: step,
        sentences,
        settledSentenceIndex: null,
      });
      expect(position).not.toBeNull();
      const label = `${position?.sentenceIndex}:${position?.wordIndex}`;
      if (visited.at(-1) !== label) {
        visited.push(label);
      }
    }
    expect(visited).toEqual(["0:0", "0:1", "1:0", "1:1"]);
  });

  it("trusts the sentence the voice has started over the fraction", () => {
    expect(
      activeNarrationPosition({
        progressPercent: 4,
        sentences,
        settledSentenceIndex: 1,
      })
    ).toEqual({ sentenceIndex: 1, wordIndex: 0 });
  });

  it("ignores a settled index outside the step", () => {
    expect(
      activeNarrationPosition({
        progressPercent: 25,
        sentences,
        settledSentenceIndex: 7,
      })
    ).toEqual({ sentenceIndex: 0, wordIndex: 1 });
  });

  it("handles a step with a single sentence", () => {
    const single = [["Only", "line."]];
    expect(
      activeNarrationPosition({
        progressPercent: 100,
        sentences: single,
        settledSentenceIndex: null,
      })
    ).toEqual({ sentenceIndex: 0, wordIndex: 1 });
  });

  it("clamps progress outside 0..100 and non-finite values", () => {
    expect(
      activeNarrationPosition({
        progressPercent: Number.POSITIVE_INFINITY,
        sentences,
        settledSentenceIndex: null,
      })
    ).toEqual({ sentenceIndex: 0, wordIndex: 0 });
    expect(
      activeNarrationPosition({
        progressPercent: 900,
        sentences,
        settledSentenceIndex: null,
      })
    ).toEqual({ sentenceIndex: 1, wordIndex: 1 });
  });
});
