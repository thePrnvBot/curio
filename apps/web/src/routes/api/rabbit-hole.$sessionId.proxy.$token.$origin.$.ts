import { proxyRabbitHoleRequest } from "@curio/api/infrastructure/rabbit-hole/proxy";
import { proxyBasePath } from "@curio/api/infrastructure/rabbit-hole/proxy-url";
import { getRabbitHoleSession } from "@curio/api/infrastructure/rabbit-hole/sessions";
import { createFileRoute } from "@tanstack/react-router";

async function handler({
  request,
  params,
}: {
  request: Request;
  params: {
    sessionId: string;
    token: string;
    origin: string;
    _splat: string;
  };
}) {
  const session = getRabbitHoleSession(params.sessionId);

  if (session === null) {
    return new Response("Rabbit Hole session not found", { status: 404 });
  }

  if (session.browser.proxyToken !== params.token) {
    return new Response("Rabbit Hole proxy link is not valid", { status: 403 });
  }

  const basePath = proxyBasePath(
    session.browser.id,
    session.browser.proxyToken
  );

  return await proxyRabbitHoleRequest({
    basePath,
    origin: params.origin,
    parentOrigin: new URL(request.url).origin,
    request,
    session,
    splat: params._splat ?? "",
  });
}

export const Route = createFileRoute(
  "/api/rabbit-hole/$sessionId/proxy/$token/$origin/$"
)({
  server: {
    handlers: {
      DELETE: handler,
      GET: handler,
      HEAD: handler,
      OPTIONS: handler,
      PATCH: handler,
      POST: handler,
      PUT: handler,
    },
  },
});
