import type { AppRouter } from "@curio/api/routers/index";
import { Toaster } from "@curio/ui/components/sonner";
import type { QueryClient } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useRouterState,
} from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools";
import type { TRPCOptionsProxy } from "@trpc/tanstack-react-query";
import type { ThemeProviderProps } from "next-themes";
import { ThemeProvider } from "next-themes";
import { useEffect } from "react";

import { DOCUMENT_CONTENT_SECURITY_POLICY } from "@/utils/security-headers";
import { bindInteractionSounds } from "@/utils/sound";

import Header from "../components/header";
import {
  RouteErrorComponent,
  RouteNotFoundComponent,
} from "../components/route-fallbacks";

import appCss from "../index.css?url";

export interface RouterAppContext {
  trpc: TRPCOptionsProxy<AppRouter>;
  queryClient: QueryClient;
}

const THEME_COLOR = "#0a100f";

const SITE_DESCRIPTION =
  "Curio turns any prompt into a personal course — guided teaching, exercises on the go, and progress that keeps track of itself.";

const THEME_BOOT_SCRIPT = `
(function () {
  var root = document.documentElement;
  root.classList.remove("light");
  root.classList.add("dark");
  root.style.colorScheme = "dark";
})();
`;

export const Route = createRootRouteWithContext<RouterAppContext>()({
  head: () => ({
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1",
      },
      {
        title: "Curio",
      },
      {
        name: "description",
        content: SITE_DESCRIPTION,
      },
      {
        property: "og:title",
        content: "Curio",
      },
      {
        property: "og:description",
        content: SITE_DESCRIPTION,
      },
      {
        property: "og:site_name",
        content: "Curio",
      },
      {
        name: "twitter:card",
        content: "summary",
      },
      {
        name: "theme-color",
        content: THEME_COLOR,
      },
      {
        httpEquiv: "Content-Security-Policy",
        content: DOCUMENT_CONTENT_SECURITY_POLICY,
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "icon",
        type: "image/svg+xml",
        href: "/favicon.svg",
      },
    ],
    scripts: [
      {
        children: THEME_BOOT_SCRIPT,
      },
    ],
  }),

  component: RootDocument,
  errorComponent: RouteErrorComponent,
  notFoundComponent: RouteNotFoundComponent,
});

const themeProviderProps: ThemeProviderProps = {
  attribute: "class",
  defaultTheme: "dark",
  disableTransitionOnChange: true,
  enableSystem: false,
  forcedTheme: "dark",
};

function RootDocument() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  const isDirectorChat = pathname === "/chat" || pathname.startsWith("/chat/");

  useEffect(() => bindInteractionSounds(), []);

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        <a
          className="bg-background focus-visible:ring-ring fixed -top-20 left-2 z-100 rounded-md px-3 py-1.5 text-sm font-medium shadow-md outline-none focus:top-2 focus-visible:ring-2"
          href="#main-content"
        >
          Skip to content
        </a>
        <ThemeProvider {...themeProviderProps}>
          <div className="flex h-svh flex-col">
            <Header />
            <main
              className={`flex min-h-0 flex-1 flex-col outline-none ${
                isDirectorChat ? "" : "pt-14"
              }`}
              id="main-content"
              tabIndex={-1}
            >
              <Outlet />
            </main>
          </div>
          <Toaster richColors />
          {import.meta.env.DEV && (
            <>
              <TanStackRouterDevtools position="bottom-left" />
              <ReactQueryDevtools
                buttonPosition="bottom-right"
                position="bottom"
              />
            </>
          )}
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  );
}
