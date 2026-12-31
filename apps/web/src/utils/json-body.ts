/** Result of consuming a JSON request body with an actual-byte limit. */
export type LimitedJsonBodyResult =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly reason: "invalid" | "too-large" };

function invalidJsonBody() {
  const result: LimitedJsonBodyResult = { ok: false, reason: "invalid" };

  return result;
}

function parseJsonBytes(bytes: Uint8Array) {
  try {
    const body: unknown = JSON.parse(new TextDecoder().decode(bytes));
    const result: LimitedJsonBodyResult = { body, ok: true };

    return result;
  } catch {
    return invalidJsonBody();
  }
}

/**
 * Reads at most `maxBytes` from the request stream. Content-Length is only an
 * early rejection hint: chunked requests and understated lengths are still
 * limited by counting every byte actually read.
 */
export const readLimitedJsonBody: (
  request: Request,
  maxBytes: number
) => Promise<LimitedJsonBodyResult> = async (request, maxBytes) => {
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
      } catch (error: unknown) {
        console.warn("Failed to cancel request body reader", error);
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
};
