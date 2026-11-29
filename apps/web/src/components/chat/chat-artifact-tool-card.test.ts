import { Option } from "effect";
import { describe, expect, it } from "vitest";

import {
  artifactToolTitle,
  formatArtifactSize,
} from "./chat-artifact-tool-card";

describe("formatArtifactSize", () => {
  it("labels bytes below one kilobyte", () => {
    expect(formatArtifactSize(0)).toBe("0 B");
    expect(formatArtifactSize(512)).toBe("512 B");
  });

  it("shows one decimal for small kilobyte sizes", () => {
    expect(formatArtifactSize(1536)).toBe("1.5 KB");
    expect(formatArtifactSize(4608)).toBe("4.5 KB");
  });

  it("drops the decimal once sizes read cleanly", () => {
    expect(formatArtifactSize(15 * 1024)).toBe("15 KB");
    expect(formatArtifactSize(2 * 1024 * 1024)).toBe("2 MB");
  });
});

describe("artifactToolTitle", () => {
  it("describes the running state generically", () => {
    expect(artifactToolTitle("input-streaming", Option.none())).toBe(
      "Building your artifact…"
    );
    expect(artifactToolTitle("input-available", Option.none())).toBe(
      "Building your artifact…"
    );
  });

  it("uses the artifact's own name when it is known", () => {
    expect(artifactToolTitle("input-streaming", Option.some("Wave lab"))).toBe(
      "Building Wave lab…"
    );
    expect(artifactToolTitle("output-available", Option.some("Wave lab"))).toBe(
      "Wave lab ready"
    );
  });

  it("falls back to the artifact label on completion", () => {
    expect(artifactToolTitle("output-available", Option.none())).toBe(
      "Artifact ready"
    );
  });

  it("names failures without blaming the learner", () => {
    expect(artifactToolTitle("output-error", Option.none())).toBe(
      "Artifact failed"
    );
    expect(artifactToolTitle("output-denied", Option.some("Synth"))).toBe(
      "Synth failed"
    );
  });
});
