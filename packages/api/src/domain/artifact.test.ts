import { describe, expect, it } from "vitest";

import {
  BLOCKING_DIALOG_REJECTION,
  countArtifactClassUsage,
  findBlockingDialogCalls,
  findUnnamedControls,
  guessMediaTypeFromFilename,
  isInteractiveArtifactHtml,
  MAX_ARTIFACT_COPY_CHARACTERS,
  unnamedControlsRejection,
  visibleArtifactText,
} from "./artifact";
import type { GeneratedArtifactBrief } from "./artifact";

describe("artifact domain types", () => {
  it("can construct a generated artifact brief", () => {
    const brief: GeneratedArtifactBrief = {
      title: "My App",
      filename: "index.html",
      mediaType: "text/html",
      content: "<h1>Hello</h1>",
      summary: "A simple HTML artifact.",
    };

    expect(brief.filename).toBe("index.html");
    expect(brief.mediaType).toBe("text/html");
  });

  it("resolves media types from known filename extensions", () => {
    expect(guessMediaTypeFromFilename("index.html")).toBe("text/html");
    expect(guessMediaTypeFromFilename("report.MD")).toBe("text/markdown");
    expect(guessMediaTypeFromFilename("design.svg")).toBe("image/svg+xml");
    expect(guessMediaTypeFromFilename("archive.zip")).toBeUndefined();
    expect(guessMediaTypeFromFilename("no-extension")).toBeUndefined();
  });
});

describe("interactive artifact checks", () => {
  it("measures visible copy without scripts, styles or markup", () => {
    const html =
      "<style>.x{color:red}</style><h1>Pulse</h1><p>Rate &amp; level</p><script>const hidden = 'text';</script>";

    expect(visibleArtifactText(html)).toBe("Pulse Rate level");
    expect(visibleArtifactText(html).length).toBeLessThan(
      MAX_ARTIFACT_COPY_CHARACTERS
    );
  });

  it("requires both a control and a script", () => {
    expect(
      isInteractiveArtifactHtml(
        '<input type="range"><script>document.querySelector("input")</script>'
      )
    ).toBe(true);
    expect(isInteractiveArtifactHtml("<h1>Static</h1>")).toBe(false);
    expect(
      isInteractiveArtifactHtml('<input type="range"><h1>No script</h1>')
    ).toBe(false);
  });

  it("counts class tokens and BEM variants without substring matches", () => {
    const html =
      '<div class="card card--quiet"><p class="card__head">A</p></div><div class="cardigan">B</div>';

    expect(countArtifactClassUsage(html, "card")).toBe(3);
    expect(countArtifactClassUsage(html, "btn")).toBe(0);
  });
});

describe("blocking dialog checks", () => {
  it("finds every dialog flavor, including window-prefixed calls", () => {
    expect(
      findBlockingDialogCalls(
        '<script>window.alert("x"); if (confirm("y")) prompt("z")</script>'
      )
    ).toEqual(["alert(", "confirm(", "prompt("]);
  });

  it("keeps the first-seen order and drops duplicates", () => {
    expect(findBlockingDialogCalls("confirm(1); alert(2); confirm(3)")).toEqual(
      ["confirm(", "alert("]
    );
  });

  it("accepts documents that never call a dialog", () => {
    expect(
      findBlockingDialogCalls(
        '<button type="button">Record</button><script>console.log("recording")</script>'
      )
    ).toEqual([]);
  });

  it("carries the exact rejection copy", () => {
    // Asserted verbatim against a literal, not the exported constant, so
    // copy edits must consciously update this test.
    expect(BLOCKING_DIALOG_REJECTION).toBe(
      "Artifacts cannot use alert(), confirm() or prompt(): the sandboxed frame blocks them and the tool would look frozen to the user. Report the outcome inline instead — a .note beside the stage, or a .trace or .console entry."
    );
  });
});

describe("accessible name checks", () => {
  it("accepts controls named by inner text, label for, wrapping label or aria", () => {
    const html =
      '<label for="rate">Rate</label>' +
      '<input id="rate" type="range">' +
      '<label class="switch"><input type="checkbox"><span class="switch__track"></span>Damping</label>' +
      '<button class="btn" type="button">Start</button>' +
      '<input type="text" aria-label="Amplitude">' +
      '<select id="mode"><option>Sine</option></select><label for="mode">Mode</label>';

    expect(findUnnamedControls(html)).toEqual([]);
  });

  it("accepts self-named submit inputs and skips hidden inputs entirely", () => {
    const html =
      '<form><input type="hidden" name="token"><input type="submit" value="Apply"></form>';

    expect(findUnnamedControls(html)).toEqual([]);
  });

  it("flags bare controls with per-tag ordinals", () => {
    const html =
      '<input type="range"><input type="range">' +
      '<button type="button"></button>' +
      "<select></select><textarea></textarea>";

    expect(findUnnamedControls(html)).toEqual([
      "input #1",
      "input #2",
      "button #1",
      "select #1",
      "textarea #1",
    ]);
  });

  it("does not count icon-only buttons as named", () => {
    const html =
      '<button type="button"><svg viewBox="0 0 10 10"><path d="M1 1"/></svg></button>';

    expect(findUnnamedControls(html)).toEqual(["button #1"]);
  });

  it("treats a label that closed before the control as no association", () => {
    const html =
      '<label for="rate">Rate</label><input id="rate" type="range"><label>Done</label><input type="range">';

    expect(findUnnamedControls(html)).toEqual(["input #2"]);
  });

  it("requires submit inputs to carry their own value", () => {
    expect(findUnnamedControls('<input type="submit">')).toEqual(["input #1"]);
  });

  it("carries the exact rejection copy for the first offenders", () => {
    expect(unnamedControlsRejection(["input #1"])).toBe(
      "Artifacts must give every control an accessible name: found 1 unnamed control (input #1). Name each one with inner text, a <label for>, aria-label or aria-labelledby so keyboard and screen-reader users can operate the tool."
    );
    expect(
      unnamedControlsRejection([
        "input #1",
        "button #1",
        "select #1",
        "textarea #1",
        "input #2",
        "button #2",
      ])
    ).toBe(
      "Artifacts must give every control an accessible name: found 6 unnamed controls (input #1, button #1, select #1, textarea #1, and 2 more). Name each one with inner text, a <label for>, aria-label or aria-labelledby so keyboard and screen-reader users can operate the tool."
    );
  });
});
