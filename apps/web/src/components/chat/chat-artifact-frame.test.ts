import { describe, expect, it } from "vitest";

import { injectSandboxedHeightProbe } from "./chat-artifact-frame";

describe("injectSandboxedHeightProbe", () => {
  it("injects before the closing body tag", () => {
    const result = injectSandboxedHeightProbe(
      "<html><body><p>hi</p></body></html>"
    );
    expect(result).toContain("curio-artifact-height");
    expect(result.indexOf("curio-artifact-height")).toBeLessThan(
      result.indexOf("</body>")
    );
    expect(result.endsWith("</body></html>")).toBe(true);
  });

  it("targets the last closing body tag when script text mentions one", () => {
    const html =
      '<html><body><script>const template = "</body>";</script><p>hi</p></body></html>';
    const result = injectSandboxedHeightProbe(html);

    expect(result).toContain('const template = "</body>";');
    // The probe sits after the script's string literal, before the final tag.
    const probeIndex = result.indexOf("curio-artifact-height");
    expect(probeIndex).toBeGreaterThan(result.indexOf("const template"));
    expect(result.lastIndexOf("</body>")).toBeGreaterThan(probeIndex);
  });

  it("handles uppercase tags and appends when no body tag exists", () => {
    const uppercase = injectSandboxedHeightProbe(
      "<html><BODY><p>hi</p></BODY></html>"
    );
    expect(uppercase).toContain("curio-artifact-height");
    expect(uppercase.indexOf("curio-artifact-height")).toBeLessThan(
      uppercase.indexOf("</BODY>")
    );

    const fragment = injectSandboxedHeightProbe("<div>fragment</div>");
    expect(fragment.startsWith("<div>fragment</div>")).toBe(true);
    expect(fragment).toContain("curio-artifact-height");
  });
});
