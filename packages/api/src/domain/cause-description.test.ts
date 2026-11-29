import { describe, expect, it } from "vitest";

import { describeCause } from "./cause-description";

describe("describeCause", () => {
  it("returns a string cause verbatim", () => {
    expect(describeCause("the gateway timed out")).toBe(
      "the gateway timed out"
    );
    expect(describeCause("")).toBe("");
  });

  it("describes a plain error as name and message", () => {
    expect(describeCause(new TypeError("fetch failed"))).toBe(
      "TypeError: fetch failed"
    );
  });

  it("unwraps an Error.cause chain in parentheses", () => {
    const outer = new Error("model call failed");
    outer.cause = new Error("socket hang up");

    expect(describeCause(outer)).toBe(
      "Error: model call failed (Error: socket hang up)"
    );
  });

  it("unwraps nested Error.cause chains one level deep", () => {
    const root = new Error("connection refused");
    const middle = new Error("request failed");
    middle.cause = root;
    const outer = new Error("generation failed");
    outer.cause = middle;

    expect(describeCause(outer)).toBe(
      "Error: generation failed (Error: request failed (Error: connection refused))"
    );
  });

  it("stops unwrapping at the nesting depth limit instead of walking a long chain", () => {
    // Six chained errors: the cap only describes the outer five.
    const top = new Error("depth one");
    let current: Error = top;
    for (const message of [
      "depth two",
      "depth three",
      "depth four",
      "depth five",
      "depth six",
    ]) {
      const next = new Error(message);
      current.cause = next;
      current = next;
    }

    const description = describeCause(top);

    expect(description).toContain("Error: depth one");
    expect(description).toContain("Error: depth five");
    expect(description).not.toContain("depth six");
    expect(description.match(/\(/gu)).toHaveLength(4);
  });

  it("survives a cyclic Error.cause chain", () => {
    const first = new Error("first");
    const second = new Error("second");
    first.cause = second;
    second.cause = first;

    expect(describeCause(first)).toBe(
      "Error: first (Error: second (Error: first (Error: second (Error: first))))"
    );
  });

  it("stops at an error whose cause is null or undefined", () => {
    const withNullCause = new Error("outer");
    withNullCause.cause = null;

    expect(describeCause(withNullCause)).toBe("Error: outer");

    const withUndefinedCause = new Error("outer");
    withUndefinedCause.cause = undefined;

    expect(describeCause(withUndefinedCause)).toBe("Error: outer");
  });

  it("prefers a gateway payload's errorText over its raw JSON", () => {
    expect(
      describeCause({
        errorText: "Provider rejected the request (code 400)",
        requestId: "req-7",
      })
    ).toBe("Provider rejected the request (code 400)");
  });

  it("serializes plain objects without a string errorText", () => {
    expect(describeCause({ status: 502 })).toBe('{"status":502}');
    expect(describeCause({ errorText: 42 })).toBe('{"errorText":42}');
  });

  it("falls back to unknown cause for primitives and nullish values", () => {
    expect(describeCause(null)).toBe("unknown cause");
    // oxlint-disable-next-line unicorn/no-useless-undefined -- undefined IS the input under test
    expect(describeCause(undefined)).toBe("unknown cause");
    expect(describeCause(42)).toBe("unknown cause");
    expect(describeCause(true)).toBe("unknown cause");
  });
});
