import { describe, expect, it, vi } from "vitest";

// Imported at the top like every other import; vi.mock factories hoist
// above the imports automatically, so the route modules below still see
// the mocked services.
import { Route as AuthApiRoute } from "../routes/api/auth/$";
import { Route as TrpcApiRoute } from "../routes/api/trpc/$";
import {
  API_CONTENT_SECURITY_POLICY,
  CROSS_ORIGIN_ISOLATION_HEADERS,
  DOCUMENT_CONTENT_SECURITY_POLICY,
  SECURITY_HEADERS,
  withCrossOriginIsolationHeaders,
  withSecurityHeaders,
} from "./security-headers";

// The API route modules under test pull the app's server services (auth,
// runtime, ENV). Mocked so the test exercises the route handler itself —
// what matters here is that the response is wrapped, not that better-auth
// or tRPC work.
vi.mock("@/services", () => ({
  auth: {
    handler: () => {
      const response = Response.json({ ok: true });
      response.headers.append("set-cookie", "curio-session=test-token");
      return Promise.resolve(response);
    },
  },
  curioRuntime: {},
}));

vi.mock("@trpc/server/adapters/fetch", () => ({
  fetchRequestHandler: () => Promise.resolve(Response.json({ ok: true })),
}));

/** The context shape TanStack Start passes to a server route handler. */
interface RouteHandlerContext {
  context: Record<string, unknown>;
  next: () => { context: undefined; isNext: true };
  params: Record<string, string>;
  pathname: string;
  request: Request;
}

type RouteHandlerFn = (
  context: RouteHandlerContext
) => Promise<Response | undefined>;

/** Narrows a route's `handlers.GET` (typed loosely in the route registry)
 * to the callable signature the framework invokes. */
function asRouteHandler(candidate: unknown): RouteHandlerFn {
  if (typeof candidate !== "function") {
    throw new TypeError("GET handler is not a function");
  }
  return candidate as RouteHandlerFn;
}

async function callGetHandler(
  handlers: { GET?: unknown } | undefined,
  request: Request,
  params: Record<string, string>
): Promise<Response | undefined> {
  const handler = asRouteHandler(handlers?.GET);
  const result = await handler({
    context: {},
    next: () => ({ context: undefined, isNext: true }),
    params,
    pathname: "/api",
    request,
  });
  return result;
}

describe("security-headers", () => {
  it("restricts document images to self, data and blob", () => {
    expect(DOCUMENT_CONTENT_SECURITY_POLICY).toBe(
      "img-src 'self' data: blob:; base-uri 'self';"
    );
    expect(DOCUMENT_CONTENT_SECURITY_POLICY).toContain(
      "img-src 'self' data: blob:"
    );
  });

  it("does not apply API network restrictions to the document", () => {
    expect(DOCUMENT_CONTENT_SECURITY_POLICY).not.toContain(
      "default-src 'self'"
    );
    expect(DOCUMENT_CONTENT_SECURITY_POLICY).not.toContain(
      "connect-src 'self'"
    );
    expect(DOCUMENT_CONTENT_SECURITY_POLICY).not.toContain("frame-src");
    expect(DOCUMENT_CONTENT_SECURITY_POLICY).not.toContain("media-src");
  });

  it("keeps the full policy on API responses", () => {
    expect(SECURITY_HEADERS["Content-Security-Policy"]).toBe(
      API_CONTENT_SECURITY_POLICY
    );
    expect(API_CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
    expect(API_CONTENT_SECURITY_POLICY).toContain("connect-src 'self'");
    expect(API_CONTENT_SECURITY_POLICY).toContain("img-src 'self' data: blob:");
  });

  it("applies the shared headers to a response", () => {
    const response = withSecurityHeaders(
      Response.json({ ok: true }, { status: 200 })
    );
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(response.headers.get(name)).toBe(value);
    }
  });

  it("preserves the original response body and status", async () => {
    const response = withSecurityHeaders(
      Response.json({ ok: true }, { status: 201 })
    );
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  it("wraps auth API responses without dropping their cookies", async () => {
    const handlers = AuthApiRoute.options.server?.handlers;
    if (typeof handlers === "function") {
      throw new TypeError("auth route handlers should be a plain object");
    }
    const response = await callGetHandler(
      handlers as { GET?: unknown },
      new Request("http://localhost:3001/api/auth/get-session"),
      { _splat: "get-session" }
    );
    expect(response).toBeInstanceOf(Response);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(response?.headers.get(name)).toBe(value);
    }
    // Session cookies must survive the wrapper: sign-in/up flows depend on
    // them being set on the wrapped response.
    expect(response?.headers.get("set-cookie")).toContain(
      "curio-session=test-token"
    );
  });

  it("wraps tRPC API responses", async () => {
    const handlers = TrpcApiRoute.options.server?.handlers;
    if (typeof handlers === "function") {
      throw new TypeError("trpc route handlers should be a plain object");
    }
    const response = await callGetHandler(
      handlers as { GET?: unknown },
      new Request("http://localhost:3001/api/trpc/chats.list"),
      { _splat: "chats.list" }
    );
    expect(response).toBeInstanceOf(Response);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(response?.headers.get(name)).toBe(value);
    }
  });

  it("publishes the COOP/COEP pair that enables cross-origin isolation", () => {
    expect(CROSS_ORIGIN_ISOLATION_HEADERS).toEqual({
      "Cross-Origin-Embedder-Policy": "credentialless",
      "Cross-Origin-Opener-Policy": "same-origin",
    });
  });

  it("wraps document responses with cross-origin isolation headers", async () => {
    const original = new Response("<html></html>", {
      headers: { "content-type": "text/html" },
      status: 200,
    });
    const response = withCrossOriginIsolationHeaders(original);
    for (const [name, value] of Object.entries(
      CROSS_ORIGIN_ISOLATION_HEADERS
    )) {
      expect(response.headers.get(name)).toBe(value);
    }
    expect(response.headers.get("content-type")).toBe("text/html");
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("<html></html>");
  });
});
