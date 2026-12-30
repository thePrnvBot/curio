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

/** Mirrors the `--background` token in packages/ui globals.css so browser
 * chrome matches the page in both modes. */
const THEME_COLOR_LIGHT = "oklch(0.976 0.006 150)";
const THEME_COLOR_DARK = "oklch(0.105 0.004 160)";

const SITE_DESCRIPTION =
  "Curio turns any prompt into a personal course — guided teaching, exercises on the go, and progress that keeps track of itself.";

/**
 * Runs before hydration so dark-mode users never see a light flash.
 *
 * It replicates what next-themes (attribute="class", defaultTheme "system",
 * storage key "theme") does on mount: resolve the stored preference — system
 * falls back to `prefers-color-scheme` — then set the `light`/`dark` class
 * and `color-scheme` on the root element. next-themes takes over afterwards
 * and lands on the same state, so hydration never fights this script.
 */
const THEME_BOOT_SCRIPT = `
(function () {
  try {
    var stored = localStorage.getItem("theme");
    var theme = stored === null ? "system" : stored;
    var resolved =
      theme === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : theme;
    var root = document.documentElement;
    root.classList.remove("light", "dark");
    root.classList.add(resolved);
    if (resolved === "light" || resolved === "dark") {
      root.style.colorScheme = resolved;
    }
  } catch (_error) {}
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
      // Fallback only: every content route sets its own title.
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
        media: "(prefers-color-scheme: light)",
        name: "theme-color",
        content: THEME_COLOR_LIGHT,
      },
      {
        media: "(prefers-color-scheme: dark)",
        name: "theme-color",
        content: THEME_COLOR_DARK,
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
  defaultTheme: "system",
  disableTransitionOnChange: true,
  enableSystem: true,
};

function RootDocument() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const isDirectorChat =
    pathname === "/chat" || pathname.startsWith("/chat/");

  // Once for the document: delegated data-cue bindings + the saved sound
  // preference. bindInteractionSounds returns the unbind cleanup.
  useEffect(() => bindInteractionSounds(), []);

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        {/* First tab stop: keyboard users can jump past the nav dock. */}
        <a
          className="bg-background focus-visible:ring-ring sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-100 focus:rounded-md focus:px-3 focus:py-1.5 focus:text-[13px] focus:font-medium focus:shadow-md focus:outline-none focus-visible:ring-2"
          href="#main-content"
        >
          Skip to content
        </a>
        <ThemeProvider {...themeProviderProps}>
          <div className="flex h-svh flex-col">
            {/* Chat uses the full viewport; its dock overlays content and
              reveals only when the pointer reaches the top edge. */}
            <Header />
            <main
              className={`flex min-h-0 flex-1 flex-col ${
                isDirectorChat ? "" : "pt-14"
              }`}
              id="main-content"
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
