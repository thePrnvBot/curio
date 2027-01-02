import { WASM_MODEL_REVISION } from "./voice-engine-plan";

const VOICE_CACHE_NAME = "kokoro-voices";
const VOICE_DATA_URL = `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${WASM_MODEL_REVISION}/voices`;
const voiceDataCache = new Map<string, Float32Array>();

async function readCachedVoice(url: string, cache: Cache) {
  try {
    const response = await cache.match(url);

    return response ? await response.arrayBuffer() : null;
  } catch (error) {
    console.warn("Unable to read Kokoro voice cache", error);

    return null;
  }
}

async function writeCachedVoice(
  url: string,
  data: ArrayBuffer,
  cache: Cache,
  headers: Headers
) {
  try {
    await cache.put(url, new Response(data, { headers }));
  } catch (error) {
    console.warn("Unable to cache Kokoro voice", error);
  }
}

export async function loadKokoroVoiceData(voiceId: string) {
  const cached = voiceDataCache.get(voiceId);

  if (cached !== undefined) {
    return cached;
  }

  const url = `${VOICE_DATA_URL}/${voiceId}.bin`;
  let cache: Cache | null = null;
  let buffer: ArrayBuffer | null = null;

  try {
    if (typeof caches !== "undefined") {
      cache = await caches.open(VOICE_CACHE_NAME);
      buffer = await readCachedVoice(url, cache);
    }
  } catch (error) {
    console.warn("Unable to open Kokoro voice cache", error);
  }

  if (buffer === null) {
    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(
        `Could not load Kokoro voice ${voiceId} (${response.status})`
      );
    }

    buffer = await response.arrayBuffer();

    if (cache !== null) {
      await writeCachedVoice(url, buffer, cache, response.headers);
    }
  }

  const voiceData = new Float32Array(buffer);
  voiceDataCache.set(voiceId, voiceData);

  return voiceData;
}
