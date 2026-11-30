import { describe, expect, it } from "vitest";

import {
  codeSourceLines,
  EMPTY_CODE_FRAME,
  nextCodeFrame,
  visibleCodeLineIds,
} from "./guided-code-frame";

const LINE_HEIGHT = 32;

function frameFor(source: string, previous = EMPTY_CODE_FRAME) {
  return nextCodeFrame(previous, source, LINE_HEIGHT);
}

function visible(frame: ReturnType<typeof frameFor>) {
  return frame.lines.filter((line) => line.visible);
}

function ids(source: string, previous = EMPTY_CODE_FRAME) {
  return visible(frameFor(source, previous)).map((line) => line.id);
}

describe("codeSourceLines", () => {
  it("splits lines and keeps blank lines inside an excerpt", () => {
    expect(codeSourceLines("a\n\nb")).toEqual(["a", "", "b"]);
  });

  it("treats an empty excerpt as having no lines", () => {
    expect(codeSourceLines("")).toEqual([]);
  });
});

describe("nextCodeFrame", () => {
  it("numbers the first frame from zero in reading order", () => {
    const frame = frameFor("const a = 1;\nreturn a;");

    expect(visible(frame).map((line) => line.id)).toEqual([0, 1]);
    expect(visible(frame).map((line) => line.y)).toEqual([0, LINE_HEIGHT]);
    expect(frame.visibleCount).toBe(2);
    expect(visibleCodeLineIds(frame)).toEqual([0, 1]);
  });

  it("keeps every id when the source does not change", () => {
    const first = frameFor("a\nb\nc");

    expect(ids("a\nb\nc", first)).toEqual([0, 1, 2]);
  });

  it("gives appended lines fresh ids and keeps the old ones", () => {
    const first = frameFor("a\nb");

    expect(ids("a\nb\nc", first)).toEqual([0, 1, 2]);
  });

  it("pools a removed line at its last position instead of dropping it", () => {
    const first = frameFor("a\nb\nc");
    const next = frameFor("a\nc", first);

    expect(ids("a\nc", first)).toEqual([0, 2]);
    const pooled = next.lines.find((line) => line.id === 1);
    expect(pooled?.visible).toBe(false);
    expect(pooled?.y).toBe(LINE_HEIGHT);
    // The surviving line moved up into the gap.
    expect(next.lines.find((line) => line.id === 2)?.y).toBe(LINE_HEIGHT);
  });

  it("brings a pooled line back when the source returns to it", () => {
    const first = frameFor("a\nb\nc");
    const reduced = frameFor("a\nc", first);
    const restored = frameFor("a\nb\nc", reduced);

    expect(ids("a\nb\nc", reduced)).toEqual([0, 1, 2]);
    expect(restored.visibleCount).toBe(3);
    expect(restored.lines.every((line) => line.visible)).toBe(true);
    // No new ids were minted: the pooled line was reused.
    expect(restored.nextId).toBe(3);
  });

  it("slides reordered lines instead of re-entering them", () => {
    const first = frameFor("a\nb");
    const swapped = frameFor("b\na", first);

    expect(ids("b\na", first)).toEqual([1, 0]);
    expect(swapped.nextId).toBe(2);
  });

  it("never reuses an id, even for repeated line text", () => {
    const first = frameFor("}\n}");
    const withThird = frameFor("}\n}\n}", first);

    expect(ids("}\n}\n}", first)).toEqual([0, 1, 2]);
    expect(new Set(withThird.lines.map((line) => line.id)).size).toBe(
      withThird.lines.length
    );
  });

  it("keeps pooled lines reachable for the next comparison", () => {
    const first = frameFor("a\nb");
    const pooled = frameFor("a", first);

    expect(pooled.lines).toHaveLength(2);
    expect(visibleCodeLineIds(pooled)).toEqual([0]);
  });

  it("applies the supplied line height", () => {
    const frame = nextCodeFrame(EMPTY_CODE_FRAME, "a\nb", 20);

    expect(frame.lines.map((line) => line.y)).toEqual([0, 20]);
  });

  it("converges after rapid forward and backward edits", () => {
    let frame = frameFor("a\nb");
    frame = frameFor("a\nb\nc", frame);
    frame = frameFor("a", frame);
    frame = frameFor("a\nb", frame);
    frame = frameFor("a\nb\nc", frame);

    expect(visible(frame).map((line) => line.text)).toEqual(["a", "b", "c"]);
    expect(new Set(frame.lines.map((line) => line.id)).size).toBe(
      frame.lines.length
    );
  });

  it("pools every line when the excerpt becomes empty", () => {
    const first = frameFor("a\nb");
    const empty = frameFor("", first);

    expect(empty.visibleCount).toBe(0);
    expect(empty.lines.every((line) => !line.visible)).toBe(true);
    expect(visibleCodeLineIds(empty)).toEqual([]);
  });
});
