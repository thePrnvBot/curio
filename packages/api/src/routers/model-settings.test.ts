import { describe, expect, it } from "vitest";

import { providerInputWithValidation, withoutApiKey } from "./model-settings";

const baseInput = {
  apiKey: "sk-user-key-12345678901234567890",
  model: "test-model",
  provider: "openai-compatible",
} as const;

describe("providerInputWithValidation", () => {
  it("accepts an OpenAI-compatible provider with its base URL", () => {
    const result = providerInputWithValidation.safeParse({
      ...baseInput,
      baseUrl: "https://gateway.example.com/v1",
    });

    expect(result.success).toBe(true);
  });

  it("accepts the fixed OpenAI provider without a base URL", () => {
    const result = providerInputWithValidation.safeParse({
      apiKey: null,
      model: "gpt-4o-mini",
      provider: "openai",
    });

    expect(result.success).toBe(true);
  });

  it("rejects a custom endpoint without its base URL", () => {
    const result = providerInputWithValidation.safeParse({
      ...baseInput,
      baseUrl: null,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const baseUrlIssues = result.error.issues.filter(
        (issue) => issue.path[0] === "baseUrl"
      );
      expect(baseUrlIssues).toHaveLength(1);
      expect(baseUrlIssues[0]?.message).toContain("base URL is required");
    }
  });

  it("rejects a base URL on the fixed OpenAI provider instead of dropping it", () => {
    const result = providerInputWithValidation.safeParse({
      apiKey: null,
      baseUrl: "https://gateway.example.com/v1",
      model: "gpt-4o-mini",
      provider: "openai",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const baseUrlIssues = result.error.issues.filter(
        (issue) => issue.path[0] === "baseUrl"
      );
      expect(baseUrlIssues).toHaveLength(1);
      expect(baseUrlIssues[0]?.message).toContain(
        "does not use a custom base URL"
      );
    }
  });

  it("rejects malformed base URLs", () => {
    const result = providerInputWithValidation.safeParse({
      ...baseInput,
      baseUrl: "not a url",
    });

    expect(result.success).toBe(false);
  });
});

describe("withoutApiKey", () => {
  const settings = {
    apiKey: "sk-user-key-12345678901234567890",
    baseUrl: "https://gateway.example.com/v1",
    model: "test-model",
    provider: "openai-compatible",
  } as const;

  it("never returns the stored key over the wire", () => {
    const redacted = withoutApiKey(settings);

    expect(redacted).not.toHaveProperty("apiKey");
    expect(JSON.stringify(redacted)).not.toContain("sk-user-key");
  });

  it("flags that a key exists instead of exposing it", () => {
    expect(withoutApiKey(settings).hasApiKey).toBe(true);
    expect(withoutApiKey({ ...settings, apiKey: null }).hasApiKey).toBe(false);
    expect(withoutApiKey({ ...settings, apiKey: "" }).hasApiKey).toBe(false);
  });

  it("keeps every other settings field as-is", () => {
    expect(withoutApiKey(settings)).toEqual({
      baseUrl: "https://gateway.example.com/v1",
      hasApiKey: true,
      model: "test-model",
      provider: "openai-compatible",
    });
  });
});
