import { describe, expect, it } from "vitest";

import { sanitizeRedirectTarget, trimUrlPunctuation } from "./links";

describe("trimUrlPunctuation", () => {
  it("trims trailing sentence punctuation", () => {
    expect(trimUrlPunctuation("https://example.com.")).toBe(
      "https://example.com"
    );
    expect(trimUrlPunctuation("https://example.com/a?b=1,")).toBe(
      "https://example.com/a?b=1"
    );
  });

  it("keeps matched parentheses and trims unmatched ones", () => {
    expect(trimUrlPunctuation("https://example.com/(wiki)")).toBe(
      "https://example.com/(wiki)"
    );
    expect(trimUrlPunctuation("https://example.com/(wiki))")).toBe(
      "https://example.com/(wiki)"
    );
  });
});

describe("sanitizeRedirectTarget", () => {
  it("accepts root-relative paths, including search and hash", () => {
    expect(sanitizeRedirectTarget("/")).toBe("/");
    expect(sanitizeRedirectTarget("/chat/abc?x=1#top")).toBe(
      "/chat/abc?x=1#top"
    );
    expect(sanitizeRedirectTarget("/courses/42?lesson=3")).toBe(
      "/courses/42?lesson=3"
    );
  });

  it("accepts a plain path with no search", () => {
    expect(sanitizeRedirectTarget("/settings")).toBe("/settings");
  });

  it("rejects protocol-relative URLs that pivot to another origin", () => {
    expect(sanitizeRedirectTarget("//evil.example")).toBeNull();
    expect(sanitizeRedirectTarget("//localhost:3001")).toBeNull();
  });

  it("rejects absolute URLs", () => {
    expect(sanitizeRedirectTarget("https://evil.example")).toBeNull();
    expect(sanitizeRedirectTarget("http://localhost:3001/settings")).toBeNull();
  });

  it("rejects relative paths without a leading slash", () => {
    expect(sanitizeRedirectTarget("settings")).toBeNull();
    expect(sanitizeRedirectTarget("chat/abc")).toBeNull();
  });

  it("rejects backslashes that browsers may treat as separators", () => {
    expect(sanitizeRedirectTarget("/\\evil.example")).toBeNull();
    expect(sanitizeRedirectTarget("/a\\b")).toBeNull();
  });

  it("rejects control characters", () => {
    expect(sanitizeRedirectTarget("/a\u0000b")).toBeNull();
    expect(sanitizeRedirectTarget("/a\u000Db")).toBeNull();
  });

  it("treats undefined and empty as no target", () => {
    // oxlint-disable-next-line unicorn/no-useless-undefined -- undefined IS the input under test
    expect(sanitizeRedirectTarget(undefined)).toBeNull();
    expect(sanitizeRedirectTarget("")).toBeNull();
  });
});
