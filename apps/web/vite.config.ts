import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import type { Plugin } from "vite";

import { documentIsolationHeadersFor } from "./src/utils/security-headers.ts";

const crossOriginIsolation = process.env.CURIO_CROSS_ORIGIN_ISOLATION !== "0";

function crossOriginIsolationHeaders() {
  return {
    name: "curio-cross-origin-isolation-headers",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = request.url ?? "/";

        if (crossOriginIsolation && !pathname.startsWith("/api/")) {
          const headers = documentIsolationHeadersFor(
            request.headers["user-agent"]
          );

          for (const [name, value] of Object.entries(headers)) {
            response.setHeader(name, value);
          }
        }

        next();
      });
    },
  } satisfies Plugin;
}

export default defineConfig({
  server: {
    host: true,
    port: 3001,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("src", import.meta.url)),
    },
  },
  build: {
    chunkSizeWarningLimit: 3000,
  },
  plugins: [
    crossOriginIsolationHeaders(),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
});
