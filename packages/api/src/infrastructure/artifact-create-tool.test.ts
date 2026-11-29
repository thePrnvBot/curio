import { describe, expect, it } from "vitest";

import {
  CREATE_ARTIFACT_TOOL_NAME,
  createArtifactTool,
} from "./artifact-create-tool";

interface ArtifactInput {
  content: string;
  filename: string;
  mediaType?: string;
  title: string;
}

interface ArtifactResult {
  artifact: { filename: string; mediaType: string; title: string };
}

const COMPACT_INTERACTIVE_HTML = `<!doctype html><html><head><title>Pulse</title></head><body><main class="page"><h1>Pulse</h1><div class="toolbar"><label for="rate">Rate</label><input id="rate" type="range" min="1" max="10" value="4"><button class="btn" type="button">Start</button></div><div class="stage"><canvas id="canvas" width="320" height="120"></canvas></div></main><script>document.querySelector('.btn').addEventListener('click',function(){});</script></body></html>`;

function executeArtifactTool(input: ArtifactInput): ArtifactResult {
  const tools = createArtifactTool();
  // The AI SDK tool wrapper carries the execute function at runtime.
  // oxlint-disable-next-line no-explicit-any
  return (tools[CREATE_ARTIFACT_TOOL_NAME] as any).execute(input);
}

/** Captures the tool's rejection copy verbatim, pinning the exact message. */
function rejectionMessage(input: ArtifactInput): string {
  try {
    executeArtifactTool(input);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected create_artifact to reject the artifact");
}

describe("create_artifact tool", () => {
  it("accepts compact interactive HTML", () => {
    const result = executeArtifactTool({
      content: COMPACT_INTERACTIVE_HTML,
      filename: "pulse.html",
      title: "Pulse",
    });

    expect(result).toEqual({
      artifact: {
        filename: "pulse.html",
        mediaType: "text/html",
        title: "Pulse",
      },
    });
  });

  it("defaults to HTML when the extension is unknown", () => {
    const result = executeArtifactTool({
      content: COMPACT_INTERACTIVE_HTML,
      filename: "pulse-lab",
      title: "Pulse",
    });

    expect(result.artifact.mediaType).toBe("text/html");
  });

  it("rejects non-HTML artifacts", () => {
    expect(() =>
      executeArtifactTool({
        content: "# Notes",
        filename: "notes.md",
        mediaType: "text/markdown",
        title: "Notes",
      })
    ).toThrow(/interactive HTML/iu);
  });

  it("rejects static HTML with no controls or script", () => {
    expect(() =>
      executeArtifactTool({
        content: "<main><h1>Demo</h1><p>A short line.</p></main>",
        filename: "demo.html",
        title: "Demo",
      })
    ).toThrow(/interactive/iu);
  });

  it("rejects explanatory prose beyond a title and one line", () => {
    const prose = "<p>".concat("word ".repeat(100), "</p>");
    expect(() =>
      executeArtifactTool({
        content: `<!doctype html><html><body><h1>Lab</h1>${prose}<input type="range" aria-label="Width"><script>document.querySelector('input').addEventListener('input',function(){});</script></body></html>`,
        filename: "lab.html",
        title: "Lab",
      })
    ).toThrow(/visible copy/iu);
  });

  it("rejects card galleries", () => {
    expect(() =>
      executeArtifactTool({
        content: `<!doctype html><html><body><h1>Lab</h1><div class="card"><input type="range" aria-label="Width"></div><div class="card">A</div><div class="card">B</div><script>document.querySelector('input').addEventListener('input',function(){});</script></body></html>`,
        filename: "lab.html",
        title: "Lab",
      })
    ).toThrow(/card gallery/iu);
  });

  it("rejects a wall of identical buttons", () => {
    const buttons = Array.from(
      { length: 5 },
      (_, index) => `<button class="btn" type="button">${index}</button>`
    ).join("");
    expect(() =>
      executeArtifactTool({
        content: `<!doctype html><html><body><h1>Lab</h1><input type="range" aria-label="Width">${buttons}<script>document.querySelector('input').addEventListener('input',function(){});</script></body></html>`,
        filename: "lab.html",
        title: "Lab",
      })
    ).toThrow(/wall of identical buttons/iu);
  });

  it("does not treat key rows as a button wall", () => {
    const keys = '<button class="key" type="button">C</button>'.repeat(8);
    const result = executeArtifactTool({
      content: `<!doctype html><html><body><h1>Keys</h1><div class="keys">${keys}</div><script>document.querySelector('.key').addEventListener('click',function(){});</script></body></html>`,
      filename: "keys.html",
      title: "Keys",
    });

    expect(result.artifact.mediaType).toBe("text/html");
  });

  it("accepts controls named by wrapping labels and aria-labels", () => {
    const content =
      "<!doctype html><html><body><h1>Mix</h1>" +
      '<label class="switch"><input type="checkbox"><span class="switch__track"></span>Damping</label>' +
      '<input type="range" aria-label="Amplitude">' +
      '<script>document.querySelector("input").addEventListener("input",function(){});</script></body></html>';
    const result = executeArtifactTool({
      content,
      filename: "mix.html",
      title: "Mix",
    });

    expect(result.artifact.mediaType).toBe("text/html");
  });

  it("rejects blocking dialogs with the exact graduated copy", () => {
    const content = COMPACT_INTERACTIVE_HTML.replace(
      "addEventListener('click',function(){});",
      "addEventListener('click',function(){alert('started');});"
    );

    expect(
      rejectionMessage({ content, filename: "pulse.html", title: "Pulse" })
    ).toBe(
      "Artifacts cannot use alert(), confirm() or prompt(): the sandboxed frame blocks them and the tool would look frozen to the user. Report the outcome inline instead — a .note beside the stage, or a .trace or .console entry."
    );
  });

  it("rejects confirm and prompt dialogs the same way", () => {
    expect(
      rejectionMessage({
        content: COMPACT_INTERACTIVE_HTML.replace(
          "addEventListener('click',function(){});",
          "addEventListener('click',function(){confirm('go?');});"
        ),
        filename: "pulse.html",
        title: "Pulse",
      })
    ).toContain("Artifacts cannot use alert(), confirm() or prompt()");

    expect(
      rejectionMessage({
        content: COMPACT_INTERACTIVE_HTML.replace(
          "addEventListener('click',function(){});",
          "addEventListener('click',function(){prompt('name?');});"
        ),
        filename: "pulse.html",
        title: "Pulse",
      })
    ).toContain("Artifacts cannot use alert(), confirm() or prompt()");
  });

  it("rejects unnamed controls with the exact graduated copy", () => {
    const content =
      "<!doctype html><html><body><h1>Lab</h1>" +
      '<input type="range"><input type="range">' +
      '<script>document.querySelectorAll("input").forEach(function(el){el.addEventListener("input",function(){});});</script></body></html>';

    expect(
      rejectionMessage({ content, filename: "lab.html", title: "Lab" })
    ).toBe(
      "Artifacts must give every control an accessible name: found 2 unnamed controls (input #1, input #2). Name each one with inner text, a <label for>, aria-label or aria-labelledby so keyboard and screen-reader users can operate the tool."
    );
  });
});
