import { describe, expect, it } from "vitest";

import { encodeWavPcm16 } from "./voice-wav";

function ascii(view: DataView, offset: number, length: number): string {
  let text = "";
  for (let index = 0; index < length; index += 1) {
    text += String.fromCodePoint(view.getUint8(offset + index));
  }
  return text;
}

describe("encodeWavPcm16", () => {
  it("writes a valid mono 16-bit PCM header", () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1]);
    const buffer = encodeWavPcm16(samples, 24_000);
    const view = new DataView(buffer);

    expect(buffer.byteLength).toBe(44 + samples.length * 2);
    expect(ascii(view, 0, 4)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(36 + samples.length * 2);
    expect(ascii(view, 8, 4)).toBe("WAVE");
    expect(ascii(view, 12, 4)).toBe("fmt ");
    expect(view.getUint16(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(24_000);
    expect(view.getUint32(28, true)).toBe(48_000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(view, 36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(samples.length * 2);
  });

  it("clamps samples outside [-1, 1] to the PCM16 range", () => {
    const samples = new Float32Array([2, -2, 1, -1]);
    const buffer = encodeWavPcm16(samples, 24_000);
    const pcm = new Int16Array(buffer, 44, samples.length);

    expect([...pcm]).toEqual([32_767, -32_767, 32_767, -32_767]);
  });

  it("preserves interior sample values", () => {
    const samples = new Float32Array([0, 0.5, -0.5]);
    const buffer = encodeWavPcm16(samples, 24_000);
    const pcm = new Int16Array(buffer, 44, samples.length);

    expect(pcm[0]).toBe(0);
    expect(pcm[1]).toBe(Math.trunc(0.5 * 32_767));
    expect(pcm[2]).toBe(Math.trunc(-0.5 * 32_767));
  });

  it("handles empty audio", () => {
    const buffer = encodeWavPcm16(new Float32Array(0), 24_000);
    const view = new DataView(buffer);

    expect(buffer.byteLength).toBe(44);
    expect(view.getUint32(40, true)).toBe(0);
  });
});
