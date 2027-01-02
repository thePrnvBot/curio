import { describe, expect, it } from "vitest";

import { phonemizeKokoroText } from "./kokoro-phonemize";

describe("phonemizeKokoroText", () => {
  it("produces Kokoro phonemes for English text", async () => {
    const phonemes = await phonemizeKokoroText("Hello, Kokoro world.", "a");

    expect(phonemes.length).toBeGreaterThan(0);
    expect(phonemes).toContain("kˈoʊkəɹoʊ");
  });

  it("supports British English", async () => {
    const phonemes = await phonemizeKokoroText("Hello world.", "b");

    expect(phonemes.length).toBeGreaterThan(0);
  });
});
