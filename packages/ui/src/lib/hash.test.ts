import { describe, expect, it } from "vitest";

import { fnv1a32 } from "./hash";

describe("fnv1a32", () => {
  it("matches the published FNV-1a 32-bit test vectors", () => {
    expect(fnv1a32("")).toBe("811c9dc5");
    expect(fnv1a32("a")).toBe("e40c292c");
    expect(fnv1a32("b")).toBe("e70c2de5");
    expect(fnv1a32("foobar")).toBe("bf9cf968");
  });

  it("is deterministic across calls", () => {
    const input = "function hello() { return 'world'; }";
    const first = fnv1a32(input);
    const second = fnv1a32(input);

    expect(first).toBe(second);
  });

  it("distinguishes near-identical strings", () => {
    expect(fnv1a32("abc")).not.toBe(fnv1a32("abd"));
  });

  it("distinguishes large bodies whose ends match", () => {
    // The exact shape the old cache key missed: same length, same first 100
    // characters, same last 100 characters, different middle. The old
    // length+first100+last100 key collided here; the hash must not.
    const prefix = "a".repeat(100);
    const suffix = "b".repeat(100);
    const first = `${prefix}X${suffix}`;
    const second = `${prefix}Y${suffix}`;

    expect(first).toHaveLength(second.length);
    expect(first.slice(0, 100)).toBe(second.slice(0, 100));
    expect(first.slice(-100)).toBe(second.slice(-100));
    expect(fnv1a32(first)).not.toBe(fnv1a32(second));
  });

  it("is stable for multi-byte characters", () => {
    const input = "你好，世界 —Curio";
    const first = fnv1a32(input);
    const second = fnv1a32(input);

    expect(first).toMatch(/^[0-9a-f]{8}$/u);
    expect(first).toBe(second);
    expect(fnv1a32("你好，世界 —Curio ")).not.toBe(first);
  });
});
