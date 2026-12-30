import type { AppRouter } from "@curio/api/routers/index";
import { QueryCache, QueryClient } from "@tanstack/react-query";
import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { createIsomorphicFn } from "@tanstack/react-start";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { createTRPCOptionsProxy } from "@trpc/tanstack-react-query";
import { toast } from "sonner";
import { z } from "zod";

import Loader from "./components/loader";
import {
  RouteErrorComponent,
  RouteNotFoundComponent,
} from "./components/route-fallbacks";
import { routeTree } from "./routeTree.gen";
import { shouldShowToast } from "./utils/toast-dedupe";
import { TRPCProvider } from "./utils/trpc";

function createQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        const message = error.message || "Could not load this data.";

        if (!shouldShowToast(`query-error:${message}`)) {
          return;
        }

        toast.error(message, {
          action: {
            label: "retry",
            onClick: () => {
              query.invalidate();
            },
          },
        });
      },
    }),
    defaultOptions: { queries: { staleTime: 60 * 1000 } },
  });
}

const serverRequestContext = createIsomorphicFn()
  .server(async (relativeUrl: string) => {
    const { getRequestHeaders, getRequestUrl } =
      await import("@tanstack/react-start/server");

    const requestHeaders = getRequestHeaders();
    const forwardedHeaders = new Headers();

    for (const name of ["cookie", "authorization"] as const) {
      const value = requestHeaders.get(name);

      if (value !== null) {
        forwardedHeaders.set(name, value);
      }
    }

    return {
      headers: forwardedHeaders,
      url: new URL(relativeUrl, getRequestUrl()).toString(),
    };
  })
  .client((_relativeUrl: string) => null);

type HttpBatchLinkOptions = NonNullable<Parameters<typeof httpBatchLink>[0]>;

type HttpBatchLinkFetch = NonNullable<HttpBatchLinkOptions["fetch"]>;

type HttpBatchLinkInit = Parameters<HttpBatchLinkFetch>[1];

async function serverFetch(
  input: RequestInfo | URL | string,
  init?: HttpBatchLinkInit
) {
  // oxlint-disable typescript/no-unsafe-type-assertion -- httpBatchLink's RequestInitEsque is structurally compatible with RequestInit for this server fetch wrapper
  // SAFETY: httpBatchLink's RequestInitEsque is structurally compatible with RequestInit for this server fetch wrapper.
  const requestInit = init as RequestInit | undefined;
  // oxlint-enable typescript/no-unsafe-type-assertion

  if ("window" in globalThis) {
    return await fetch(input, { ...requestInit, credentials: "include" });
  }

  const parsedInput = z.string().safeParse(input);

  if (!parsedInput.success || !parsedInput.data.startsWith("/")) {
    return await fetch(input, { ...requestInit, credentials: "include" });
  }

  const serverContext = await serverRequestContext(parsedInput.data);

  if (serverContext === null) {
    return await fetch(input, { ...requestInit, credentials: "include" });
  }

  const headers = new Headers(requestInit?.headers);

  for (const [name, value] of serverContext.headers) {
    headers.set(name, value);
  }

  return await fetch(serverContext.url, {
    ...requestInit,
    credentials: "include",
    headers,
  });
}

const trpcClient = createTRPCClient<AppRouter>({
  links: [
    httpBatchLink({
      url: "/api/trpc",
      fetch: async (input, init) => await serverFetch(input, init),
    }),
  ],
});

export const getRouter = () => {
  const queryClient = createQueryClient();

  const trpc = createTRPCOptionsProxy({
    client: trpcClient,
    queryClient,
  });

  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadDelay: 80,
    defaultPreloadStaleTime: 0,
    context: { trpc, queryClient },
    defaultPendingComponent: () => <Loader />,
    defaultErrorComponent: RouteErrorComponent,
    defaultNotFoundComponent: RouteNotFoundComponent,
    Wrap: ({ children }) => (
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        {children}
      </TRPCProvider>
    ),
  });

  setupRouterSsrQueryIntegration({
    router,
    queryClient,
  });

  return router;
};

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
