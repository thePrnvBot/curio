/**
 * 16-bit PCM mono WAV encoding for Kokoro's Float32 output.
 *
 * The sample loop writes straight into an `Int16Array` view instead of going
 * through `DataView.setInt16` per sample: kokoro returns tens of thousands of
 * samples per sentence, and the typed-array store is substantially cheaper in
 * the worker (which is single-threaded). WAV is little-endian and every
 * browser that runs WebGPU/WASM is little-endian, so the native store order
 * matches the format.
 */

const WAV_HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;
const PCM16_MAX_AMPLITUDE = 32_767;
const SAMPLE_RATE_OFFSET = 24;

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.codePointAt(index) ?? 0);
  }
}

/** Float32 samples in [-1, 1] -> 16-bit PCM mono WAV bytes. */
export function encodeWavPcm16(
  samples: Float32Array,
  sampleRate: number
): ArrayBuffer {
  const sampleCount = samples.length;
  const dataByteLength = sampleCount * BYTES_PER_SAMPLE;
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint16(16, 16, true);
  // 1 = linear PCM
  view.setUint16(20, 1, true);
  // mono channel
  view.setUint16(22, 1, true);
  view.setUint32(SAMPLE_RATE_OFFSET, sampleRate, true);
  view.setUint32(28, sampleRate * BYTES_PER_SAMPLE, true);
  view.setUint16(32, BYTES_PER_SAMPLE, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataByteLength, true);

  const pcm = new Int16Array(buffer, WAV_HEADER_BYTES, sampleCount);
  for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
    let sample = samples[sampleIndex] ?? 0;
    if (sample > 1) {
      sample = 1;
    } else if (sample < -1) {
      sample = -1;
    }
    // Int16Array stores coerce/truncate like DataView.setInt16, preserving the
    // same PCM values the old per-sample writer produced.
    pcm[sampleIndex] = sample * PCM16_MAX_AMPLITUDE;
  }
  return buffer;
}
