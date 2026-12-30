import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import type { Plugin } from "vite";

// ONNX Runtime only uses multiple WASM threads when `SharedArrayBuffer` is
// available, which requires cross-origin isolation. Production sends the
// COOP/COEP pair from the custom server entry; mirror it locally by default
// so dev matches production. Set CURIO_CROSS_ORIGIN_ISOLATION=0 to disable
// isolation locally if a third-party embed needs it.
const crossOriginIsolation = process.env.CURIO_CROSS_ORIGIN_ISOLATION !== "0";

function crossOriginIsolationHeaders(): Plugin {
  return {
    name: "curio-cross-origin-isolation-headers",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = request.url ?? "/";
        if (crossOriginIsolation && !pathname.startsWith("/api/")) {
          response.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
          response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
        }
        next();
      });
    },
  };
}

export default defineConfig({
  server: {
    // Listen on all interfaces so other devices on the local network can
    // reach the dev server (e.g. phone/tablet testing via the LAN IP).
    host: true,
    port: 3001,
  },
  resolve: {
    // Mirrors the tsconfig "@/*" path mapping (Vite has no tsconfig-paths
    // support built in; workspace packages resolve through pnpm links).
    alias: {
      "@": fileURLToPath(new URL("src", import.meta.url)),
    },
  },
  build: {
    // The WebGPU landing shader and the local voice worker are intentionally
    // large lazy chunks; the warning budget applies to eager route code.
    chunkSizeWarningLimit: 3000,
    rollupOptions: {
      onwarn(warning, warn) {
        // kokoro-js ships an IIFE bundle that reads `import.meta`; the
        // worker build replaces it with an empty object by design. Plugin
        // timings are informational and noisy for this known slow transform.
        if (
          warning.code === "EMPTY_IMPORT_META" ||
          warning.code === "PLUGIN_TIMINGS"
        ) {
          return;
        }
        warn(warning);
      },
    },
  },
  plugins: [
    crossOriginIsolationHeaders(),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
});
