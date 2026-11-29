import { describe, expect, it } from "vitest";

import {
  CURIO_ARTIFACT_CLASSES,
  CURIO_ARTIFACT_DESIGN_RULES,
  CURIO_BASELINE_STYLE,
  withCurioArtifactBaseline,
} from "./curio-baseline-style";

const DOCUMENT =
  '<!DOCTYPE html><html lang="en"><head><title>Notes</title></head><body><h1>Notes</h1></body></html>';

describe("withCurioArtifactBaseline", () => {
  it("injects the stylesheet inside the head", () => {
    const result = withCurioArtifactBaseline(DOCUMENT);
    const headIndex = result.indexOf("<head>") + "<head>".length;
    expect(result.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(result.indexOf(CURIO_BASELINE_STYLE)).toBe(headIndex);
    expect(result).toContain("<h1>Notes</h1>");
  });

  it("inserts before the artifact's own styles so they still win", () => {
    const result = withCurioArtifactBaseline(
      "<html><head><style>body{color:red}</style></head><body></body></html>"
    );
    expect(result.indexOf(CURIO_BASELINE_STYLE)).toBeLessThan(
      result.indexOf("body{color:red}")
    );
  });

  it("falls back to the html element when there is no head", () => {
    const result = withCurioArtifactBaseline("<html><body>Hi</body></html>");
    expect(result).toBe(`<html>${CURIO_BASELINE_STYLE}<body>Hi</body></html>`);
  });

  it("keeps a doctype document out of quirks mode", () => {
    const result = withCurioArtifactBaseline("<!DOCTYPE html><p>Hi</p>");
    expect(result.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(result).toContain(CURIO_BASELINE_STYLE);
  });

  it("prepends when the artifact is a bare fragment", () => {
    expect(withCurioArtifactBaseline("<p>Hi</p>")).toBe(
      `${CURIO_BASELINE_STYLE}<p>Hi</p>`
    );
  });

  it("is idempotent", () => {
    const once = withCurioArtifactBaseline(DOCUMENT, "dark");
    expect(withCurioArtifactBaseline(once, "dark")).toBe(once);
  });

  it("forces the app's scheme instead of the OS preference", () => {
    const result = withCurioArtifactBaseline(DOCUMENT, "dark");
    expect(result).toContain('data-curio-scheme","dark"');
    // The stylesheet must honour the forced attribute in both directions.
    expect(CURIO_BASELINE_STYLE).toContain(':root[data-curio-scheme="dark"]');
    expect(CURIO_BASELINE_STYLE).toContain(
      ':root:not([data-curio-scheme="light"])'
    );
  });

  it("adds no scheme script when the scheme is unknown", () => {
    expect(withCurioArtifactBaseline(DOCUMENT)).not.toContain(
      "<script data-curio-scheme"
    );
  });
});

describe("CURIO_BASELINE_STYLE", () => {
  it("styles every class the design rules are allowed to name", () => {
    for (const className of CURIO_ARTIFACT_CLASSES) {
      expect(CURIO_BASELINE_STYLE).toContain(`.${className}`);
      expect(CURIO_ARTIFACT_DESIGN_RULES).toContain(className);
    }
  });

  it("carries the light and dark token sets", () => {
    expect(CURIO_BASELINE_STYLE).toContain("--bg:oklch(97.6% 0.006 150)");
    expect(CURIO_BASELINE_STYLE).toContain("--bg:oklch(10.5% 0.004 160)");
    expect(CURIO_BASELINE_STYLE).toContain("--success:");
    expect(CURIO_BASELINE_STYLE).toContain("--warning:");
    expect(CURIO_BASELINE_STYLE).toContain("--danger:");
    expect(CURIO_BASELINE_STYLE).toContain("prefers-color-scheme:dark");
    expect(CURIO_BASELINE_STYLE).toContain("data-curio-baseline");
  });

  it("uses tokens only — no hard-coded colours or depth effects", () => {
    const css = CURIO_BASELINE_STYLE;
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/iu);
    expect(css).not.toContain("rgba(");
    expect(css).not.toContain("gradient");
    expect(css).not.toContain("box-shadow");
    expect(css).not.toContain("backdrop-filter");
  });

  it("never relies on a font the sandbox cannot load", () => {
    // Geist is listed first but every stack keeps a system fallback, because
    // the artifact frame is a null-origin document with no app fonts.
    expect(CURIO_BASELINE_STYLE).toContain("system-ui");
    expect(CURIO_BASELINE_STYLE).toContain("monospace");
  });
});

describe("the lab-grade primitives", () => {
  it("styles a real slider: grabbable track, custom thumb in both engines", () => {
    expect(CURIO_BASELINE_STYLE).toContain("input[type=range]");
    expect(CURIO_BASELINE_STYLE).toContain("cursor:grab");
    expect(CURIO_BASELINE_STYLE).toContain(
      "input[type=range]::-webkit-slider-thumb"
    );
    expect(CURIO_BASELINE_STYLE).toContain(
      "input[type=range]::-moz-range-thumb"
    );
    // The slider block: label head, live readout and tick marks.
    expect(CURIO_BASELINE_STYLE).toContain(".slider__head");
    expect(CURIO_BASELINE_STYLE).toContain(".slider__readout");
    expect(CURIO_BASELINE_STYLE).toContain(".slider__ticks");
  });

  it("styles a data readout strip with units and tabular numerals", () => {
    expect(CURIO_BASELINE_STYLE).toContain(".readouts{");
    expect(CURIO_BASELINE_STYLE).toContain(".readout__label");
    expect(CURIO_BASELINE_STYLE).toContain(".readout__value");
    expect(CURIO_BASELINE_STYLE).toContain(".readout__unit");
    expect(CURIO_BASELINE_STYLE).toContain("tabular-nums");
  });

  it("styles a scrolling trace strip for measured values", () => {
    expect(CURIO_BASELINE_STYLE).toContain(".trace{");
    expect(CURIO_BASELINE_STYLE).toContain("overflow-y:auto");
    expect(CURIO_BASELINE_STYLE).toContain(".trace__entry");
    expect(CURIO_BASELINE_STYLE).toContain(".trace__label");
    expect(CURIO_BASELINE_STYLE).toContain(".trace__value");
  });

  it("styles a presets row with an active state", () => {
    expect(CURIO_BASELINE_STYLE).toContain(".presets{");
    expect(CURIO_BASELINE_STYLE).toContain('.preset[aria-pressed="true"]');
  });

  it("styles an inline note for guidance, info and boundary errors", () => {
    expect(CURIO_BASELINE_STYLE).toContain(".note{");
    expect(CURIO_BASELINE_STYLE).toContain(".note--success");
    expect(CURIO_BASELINE_STYLE).toContain(".note--warning");
    expect(CURIO_BASELINE_STYLE).toContain(".note--danger");
    expect(CURIO_BASELINE_STYLE).toContain(".note--info");
  });
});

describe("the interaction floor", () => {
  it("keeps keyboard focus visible on every interactive surface", () => {
    expect(CURIO_BASELINE_STYLE).toContain(":focus-visible");
    expect(CURIO_BASELINE_STYLE).toContain("[tabindex],[role=slider]");
    expect(CURIO_BASELINE_STYLE).toContain(
      ".switch input:focus-visible + .switch__track"
    );
  });

  it("carries aria state styling for every pressable primitive", () => {
    expect(CURIO_BASELINE_STYLE).toContain('.segment[aria-pressed="true"]');
    expect(CURIO_BASELINE_STYLE).toContain('.key[aria-pressed="true"]');
    expect(CURIO_BASELINE_STYLE).toContain('.pad[aria-pressed="true"]');
  });

  it("sizes primary controls for touch (min 40px hit areas)", () => {
    expect(CURIO_BASELINE_STYLE).toContain(
      ".btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;min-height:2.5rem"
    );
    expect(CURIO_BASELINE_STYLE).toContain(
      ".preset{display:inline-flex;align-items:center;justify-content:center;min-height:2.5rem"
    );
    expect(CURIO_BASELINE_STYLE).toContain(
      ".switch{display:inline-flex;align-items:center;gap:.5rem;min-height:2.5rem"
    );
    expect(CURIO_BASELINE_STYLE).toContain(
      "input[type=range]{-webkit-appearance:none;appearance:none;width:100%;min-height:2.5rem"
    );
  });

  it("answers the pointer with press feedback", () => {
    expect(CURIO_BASELINE_STYLE).toContain(
      ".btn:active,.segment:active,.preset:active"
    );
    expect(CURIO_BASELINE_STYLE).toContain(
      "input[type=range]:active::-webkit-slider-thumb"
    );
  });

  it("respects reduced motion globally", () => {
    expect(CURIO_BASELINE_STYLE).toContain("prefers-reduced-motion:reduce");
    expect(CURIO_BASELINE_STYLE).toContain("transition-duration:.01ms");
  });
});

describe("CURIO_ARTIFACT_DESIGN_RULES", () => {
  it("forbids the tells of generated slop", () => {
    for (const banned of ["Lorem ipsum", "emoji", "gradient", "placeholder"]) {
      expect(CURIO_ARTIFACT_DESIGN_RULES.toLowerCase()).toContain(
        banned.toLowerCase()
      );
    }
  });

  it("says the baseline is applied automatically", () => {
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain("automatically");
  });

  it("is organized as eight concrete, checkable sections", () => {
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain(
      "ARTIFACT DESIGN CONTRACT — every artifact is an instrument"
    );
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain(
      "1. Start from the subject's real instrument."
    );
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain("2. One stage, one toolbar.");
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain(
      "3. Motion answers the user, nothing else."
    );
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain("4. Slop blacklist.");
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain(
      "5. Affordance and keyboard floor."
    );
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain("6. Copy rules");
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain(
      "7. Deterministic first render."
    );
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain(
      "8. Test the instrument mentally before writing it."
    );
  });

  it("grounds the artifact in the subject and pins determinism", () => {
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain(
      "Borrow the topic's own equipment"
    );
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain("No Math.random");
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain("Never autoplay.");
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain(
      "No alert(), confirm() or prompt()"
    );
    expect(CURIO_ARTIFACT_DESIGN_RULES).toContain("No ALL-CAPS eyebrow labels");
  });
});
