import { describe, expect, it } from "vitest";

import { normalizeChatRole, toUIMessage } from "./chat";

describe("chat domain", () => {
  describe("normalizeChatRole", () => {
    it("passes the contracted roles through", () => {
      expect(normalizeChatRole("system")).toBe("system");
      expect(normalizeChatRole("user")).toBe("user");
      expect(normalizeChatRole("assistant")).toBe("assistant");
    });

    it("degrades roles written by older versions to assistant", () => {
      // Transcript rows written before the union must stay renderable.
      expect(normalizeChatRole("tool")).toBe("assistant");
      expect(normalizeChatRole("bot")).toBe("assistant");
      expect(normalizeChatRole("")).toBe("assistant");
    });
  });

  describe("toUIMessage", () => {
    it("preserves id, role and parts", () => {
      const record = {
        id: "msg-1",
        role: "user" as const,
        parts: [{ type: "text" as const, text: "hello" }],
        createdAt: "2026-01-01T00:00:00Z",
      };

      expect(toUIMessage(record)).toEqual({
        id: "msg-1",
        role: "user",
        parts: [{ type: "text", text: "hello" }],
      });
    });
  });
});
