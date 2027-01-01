/**
 * Full policy for API/SSE responses. It intentionally excludes remote image
 * origins: model-rendered markdown must not be able to send tracking beacons
 * through image URLs. Inline `data:` and `blob:` images remain allowed.
 *
 * Note: `frame-ancestors` is ignored when delivered through a meta tag, so API
 * responses rely on `SECURITY_HEADERS`/`X-Frame-Options` for clickjacking
 * protection.
 */
export const API_CONTENT_SECURITY_POLICY =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; " +
  "font-src 'self'; " +
  "connect-src 'self'; " +
  "media-src 'self' blob: data:; " +
  "worker-src 'self' blob:; " +
  "frame-ancestors 'none'; " +
  "base-uri 'self';";

/**
 * Image-only policy for the HTML document.
 *
 * Do not add `default-src`, `connect-src`, `frame-src` or `media-src` here: the
 * app intentionally talks to Hugging Face for Kokoro narration weights and
 * embeds/plays external lesson video, so a broader policy would silently break
 * those features. Remote markdown images are still blocked on the document by
 * `img-src`, and `SafeMarkdownImage` filters them in the renderer as well.
 */
export const DOCUMENT_CONTENT_SECURITY_POLICY =
  "img-src 'self' data: blob:; base-uri 'self';";

/**
 * COOP + COEP pair that puts the top-level page into a cross-origin isolated
 * context. Isolation exposes `SharedArrayBuffer`, which ONNX Runtime needs for
 * multi-threaded WASM narration; without it `configureWasmBackend` clamps the
 * worker to a single thread.
 *
 * COEP credentialless is only applied to Chromium documents. Firefox supports
 * the response header but not credentialless frames (`<iframe credentialless>`
 * is Chromium-only), so a Firefox document with COEP blocks cross-origin
 * embeds such as lesson videos with NS_ERROR_DOM_COEP_FAILED. Firefox and
 * Safari still receive COOP; they simply run narration single-threaded.
 *
 * These are response headers (not meta tags) and must be present on the HTML
 * document. The server entry applies them to Start responses; a CDN serving
 * prerendered HTML should mirror the same User-Agent-gated pair at the edge.
 */
export const CROSS_ORIGIN_ISOLATION_HEADERS = {
  "Cross-Origin-Embedder-Policy": "credentialless",
  "Cross-Origin-Opener-Policy": "same-origin",
} satisfies Record<string, string>;

const CROSS_ORIGIN_OPENER_HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
} satisfies Record<string, string>;

/**
 * Chromium is the only engine that currently implements credentialless frames,
 * which exempt cross-origin iframes from COEP inheritance. Chrome, Edge, Brave,
 * Opera and Android WebView all carry the Chrome/ token; Firefox, Safari and
 * iOS WebKit browsers do not.
 */
export function supportsCredentiallessFrames(
  userAgent: string | null | undefined
) {
  return /(?:Chrome|Chromium)\//iu.test(userAgent ?? "");
}

export function documentIsolationHeadersFor(
  userAgent: string | null | undefined
) {
  return supportsCredentiallessFrames(userAgent)
    ? CROSS_ORIGIN_ISOLATION_HEADERS
    : CROSS_ORIGIN_OPENER_HEADERS;
}

/**
 * Minimal security headers applied to server route responses.
 *
 * In production behind a CDN (Cloudflare, Vercel, etc.) you will usually
 * configure these at the edge so they apply to static assets too; this
 * helper ensures API responses are not forgotten.
 */
export const SECURITY_HEADERS = {
  "Content-Security-Policy": API_CONTENT_SECURITY_POLICY,
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
} satisfies Record<string, string>;

function cloneResponseWithHeaders(
  response: Response,
  headers: Readonly<Record<string, string>>
) {
  const cloned = new Response(response.body, {
    headers: response.headers,
    status: response.status,
    statusText: response.statusText,
  });

  for (const [name, value] of Object.entries(headers)) {
    cloned.headers.set(name, value);
  }

  return cloned;
}

/** Return a copy of `response` with the shared security headers appended. */
export function withSecurityHeaders(response: Response) {
  return cloneResponseWithHeaders(response, SECURITY_HEADERS);
}

/** Return a copy of `response` with browser-compatible isolation headers. */
export function withCrossOriginIsolationHeaders(
  response: Response,
  userAgent: string | null | undefined
) {
  return cloneResponseWithHeaders(
    response,
    documentIsolationHeadersFor(userAgent)
  );
}
