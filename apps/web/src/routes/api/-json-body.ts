/** Result of consuming a JSON request body with an actual-byte limit. */
export type LimitedJsonBodyResult =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly reason: "invalid" | "too-large" };

function invalidJsonBody(): LimitedJsonBodyResult {
  return { ok: false, reason: "invalid" };
}

function parseJsonBytes(bytes: Uint8Array): LimitedJsonBodyResult {
  try {
    // Fetch's Body.json() UTF-8 decodes the received bytes and then parses the
    // resulting text. Decoding after all chunks arrive also preserves split
    // multi-byte characters and BOM handling.
    return { body: JSON.parse(new TextDecoder().decode(bytes)), ok: true };
  } catch {
    return invalidJsonBody();
  }
}

/**
 * Reads at most `maxBytes` from the request stream. Content-Length is only an
 * early rejection hint: chunked requests and understated lengths are still
 * limited by counting every byte actually read.
 */
export async function readLimitedJsonBody(
  request: Request,
  maxBytes: number
): Promise<LimitedJsonBodyResult> {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, reason: "too-large" };
  }

  if (request.body === null) {
    try {
      return parseJsonBytes(new TextEncoder().encode(await request.text()));
    } catch {
      return invalidJsonBody();
    }
  }

  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try {
    reader = request.body.getReader();
  } catch {
    // Match Body.json(): an already consumed or locked body is a bad request,
    // not an unhandled route failure.
    return invalidJsonBody();
  }
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      // oxlint-disable-next-line no-await-in-loop -- request chunks must be consumed sequentially to stop at the cap
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        break;
      }
      chunks.push(value);
    }
    if (totalBytes > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // The byte-limit response does not depend on successful cancellation.
      }
      return { ok: false, reason: "too-large" };
    }
  } catch {
    return invalidJsonBody();
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return parseJsonBytes(bytes);
}
