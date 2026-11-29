import { createHash } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { proxyRabbitHoleRequest } from "./proxy";
import type { StoredRabbitHoleSession } from "./sessions";

type LookupAll = (
  hostname: string,
  options: { all: true; verbatim: boolean }
) => Promise<{ address: string; family: number }[]>;

const { lookupMock } = vi.hoisted(() => ({
  lookupMock: vi.fn<LookupAll>(),
}));

vi.mock("node:dns/promises", () => ({
  lookup: lookupMock,
}));

function cookieHash(origin: string): string {
  return createHash("sha1").update(origin).digest("hex").slice(0, 12);
}

function fakeSession(
  recordPage: ReturnType<typeof vi.fn>
): StoredRabbitHoleSession {
  return {
    browser: {
      id: "rh_1",
      proxyToken: "token",
      recordPage,
    },
  } as unknown as StoredRabbitHoleSession;
}

const BASE_PATH = "/api/rabbit-hole/rh_1/proxy/token";
const PARENT_ORIGIN = "http://localhost:3001";

const fetchMock = vi.fn<typeof fetch>();

function createResponse(status: number, location?: string): Response {
  const headers = new Headers();
  if (location !== undefined) {
    headers.set("location", location);
  }
  return new Response(null, { headers, status });
}

function proxyRequest(targetUrl: string, init?: RequestInit): Request {
  return new Request(`${PARENT_ORIGIN}${BASE_PATH}/${targetUrl}`, init);
}

beforeEach(() => {
  lookupMock.mockReset();
  lookupMock.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("proxyRabbitHoleRequest", () => {
  it("forwards the page through the proxy, isolates cookies and records the visit", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        `<!doctype html><html><head><title>Docs</title><meta http-equiv="Content-Security-Policy" content="default-src 'none'"></head><body><a href="/next">Next</a><p>Hello</p></body></html>`,
        {
          headers: {
            "content-security-policy": "default-src 'none'",
            "content-type": "text/html; charset=utf-8",
            "set-cookie":
              "sid=abc; Domain=.example.com; Path=/; Secure; SameSite=None",
            "x-frame-options": "DENY",
          },
          status: 200,
        }
      )
    );

    const recordPage = vi.fn();
    const hash = cookieHash("https://example.com");
    const request = new Request(
      "http://localhost:3001/api/rabbit-hole/rh_1/proxy/token/https%3A%2F%2Fexample.com/docs",
      {
        headers: {
          accept: "text/html",
          cookie: `better-auth.session_token=secret; __curio_rh_${hash}_sid=abc`,
          "sec-fetch-dest": "iframe",
        },
        method: "GET",
      }
    );

    const response = await proxyRabbitHoleRequest({
      basePath: BASE_PATH,
      origin: "https://example.com",
      parentOrigin: PARENT_ORIGIN,
      request,
      session: fakeSession(recordPage),
      splat: "docs",
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("x-frame-options")).toBeNull();
    expect(response.headers.get("content-security-policy")).toBeNull();
    const setCookie = response.headers.get("set-cookie");
    expect(setCookie).toContain(`__curio_rh_${hash}_sid=abc`);
    expect(setCookie).toContain("Path=/api/rabbit-hole/rh_1/proxy/token");
    expect(setCookie).not.toContain("Domain=");
    expect(setCookie).not.toContain("Secure");

    const html = await response.text();
    expect(html).toContain("data-curio-tracker");
    expect(html).toContain(
      "/api/rabbit-hole/rh_1/proxy/token/https%3A%2F%2Fexample.com/next"
    );

    expect(recordPage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining("Hello"),
        title: "Docs",
        url: "https://example.com/docs",
      })
    );

    const upstreamInit = fetchMock.mock.calls[0]?.[1];
    const upstreamHeaders = upstreamInit?.headers as Headers;
    expect(upstreamHeaders.get("cookie")).toBe("sid=abc");
    expect(upstreamHeaders.get("cookie")).not.toContain("better-auth");
    expect(upstreamHeaders.get("referer")).toBe("https://example.com/docs");
  });

  it("rewrites redirects back through the proxy", async () => {
    fetchMock.mockResolvedValue(createResponse(302, "/login"));

    const response = await proxyRabbitHoleRequest({
      basePath: BASE_PATH,
      origin: "https://example.com",
      parentOrigin: PARENT_ORIGIN,
      request: proxyRequest("https%3A%2F%2Fexample.com/docs"),
      session: fakeSession(vi.fn()),
      splat: "docs",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "/api/rabbit-hole/rh_1/proxy/token/https%3A%2F%2Fexample.com/login"
    );
  });

  it("keeps non-GET body forwarding working for public targets", async () => {
    fetchMock.mockResolvedValue(createResponse(204));

    const response = await proxyRabbitHoleRequest({
      basePath: BASE_PATH,
      origin: "https://example.com",
      parentOrigin: PARENT_ORIGIN,
      request: proxyRequest("https%3A%2F%2Fexample.com%2Fsearch", {
        body: "q=hello",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        method: "POST",
      }),
      session: fakeSession(vi.fn()),
      splat: "search",
    });

    expect(response.status).toBe(204);
    const upstreamInit = fetchMock.mock.calls[0]?.[1];
    expect(upstreamInit?.method).toBe("POST");
    expect(upstreamInit?.body).toBeInstanceOf(ArrayBuffer);
  });

  it("refuses a private target before fetching it", async () => {
    const response = await proxyRabbitHoleRequest({
      basePath: BASE_PATH,
      origin: "http://192.168.1.1",
      parentOrigin: PARENT_ORIGIN,
      request: proxyRequest("http%3A%2F%2F192.168.1.1%2Fadmin"),
      session: fakeSession(vi.fn()),
      splat: "admin",
    });

    expect(response.status).toBe(400);
    expect(await response.text()).toContain("cannot open it");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(lookupMock).not.toHaveBeenCalled();
  });

  it("refuses a hostname that only resolves to private addresses", async () => {
    lookupMock.mockResolvedValue([{ address: "10.0.0.5", family: 4 }]);

    const response = await proxyRabbitHoleRequest({
      basePath: BASE_PATH,
      origin: "https://intranet.example",
      parentOrigin: PARENT_ORIGIN,
      request: proxyRequest("https%3A%2F%2Fintranet.example%2Fwiki"),
      session: fakeSession(vi.fn()),
      splat: "wiki",
    });

    expect(response.status).toBe(400);
    expect(await response.text()).toContain("non-public address");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a redirect hop into a private network without advertising it", async () => {
    fetchMock.mockResolvedValue(
      createResponse(302, "http://127.0.0.1:9000/secret")
    );

    const response = await proxyRabbitHoleRequest({
      basePath: BASE_PATH,
      origin: "https://example.com",
      parentOrigin: PARENT_ORIGIN,
      request: proxyRequest("https%3A%2F%2Fexample.com%2Flogin"),
      session: fakeSession(vi.fn()),
      splat: "login",
    });

    expect(response.status).toBe(502);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.text()).toContain("cannot open");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reflects only the configured parent origin for credentialed CORS", async () => {
    fetchMock.mockResolvedValue(createResponse(204));

    const allowed = await proxyRabbitHoleRequest({
      basePath: BASE_PATH,
      origin: "https://example.com",
      parentOrigin: PARENT_ORIGIN,
      request: proxyRequest("https%3A%2F%2Fexample.com%2Fdocs", {
        headers: { origin: PARENT_ORIGIN },
        method: "POST",
      }),
      session: fakeSession(vi.fn()),
      splat: "docs",
    });

    expect(allowed.headers.get("access-control-allow-origin")).toBe(
      PARENT_ORIGIN
    );
    expect(allowed.headers.get("access-control-allow-credentials")).toBe(
      "true"
    );
  });

  it("leaves foreign origins without a CORS reflection", async () => {
    fetchMock.mockResolvedValue(createResponse(204));

    const refused = await proxyRabbitHoleRequest({
      basePath: BASE_PATH,
      origin: "https://example.com",
      parentOrigin: PARENT_ORIGIN,
      request: proxyRequest("https%3A%2F%2Fexample.com%2Fdocs", {
        headers: { origin: "https://evil.example" },
        method: "POST",
      }),
      session: fakeSession(vi.fn()),
      splat: "docs",
    });

    expect(refused.headers.get("access-control-allow-origin")).toBeNull();
    expect(refused.headers.get("access-control-allow-credentials")).toBeNull();
  });

  it("answers only the parent-origin preflight", async () => {
    const allowed = await proxyRabbitHoleRequest({
      basePath: BASE_PATH,
      origin: "https://example.com",
      parentOrigin: PARENT_ORIGIN,
      request: proxyRequest("https%3A%2F%2Fexample.com%2Fdocs", {
        headers: {
          "access-control-request-headers": "content-type",
          origin: PARENT_ORIGIN,
        },
        method: "OPTIONS",
      }),
      session: fakeSession(vi.fn()),
      splat: "docs",
    });

    expect(allowed.status).toBe(204);
    expect(allowed.headers.get("access-control-allow-origin")).toBe(
      PARENT_ORIGIN
    );
    expect(allowed.headers.get("access-control-allow-headers")).toBe(
      "content-type"
    );

    const refused = await proxyRabbitHoleRequest({
      basePath: BASE_PATH,
      origin: "https://example.com",
      parentOrigin: PARENT_ORIGIN,
      request: proxyRequest("https%3A%2F%2Fexample.com%2Fdocs", {
        headers: {
          "access-control-request-headers": "content-type",
          origin: "https://evil.example",
        },
        method: "OPTIONS",
      }),
      session: fakeSession(vi.fn()),
      splat: "docs",
    });

    expect(refused.status).toBe(204);
    expect(refused.headers.get("access-control-allow-origin")).toBeNull();
    expect(refused.headers.get("access-control-allow-credentials")).toBeNull();
  });
});
