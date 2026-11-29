import { fileURLToPath } from "node:url";

import { defineProject } from "vitest/config";

export default defineProject({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("src", import.meta.url)),
    },
  },
  test: {
    // NOTE: vitest suggests pool: "vmThreads" to reuse jsdom per worker, but
    // the VM sandbox has no Web Streams globals, so the AI SDK's
    // eventsource-parser import fails at module load. Correctness wins over
    // the ~25% environment-setup saving; keep the default worker pool.
    environment: "jsdom",
    globals: true,
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    setupFiles: ["src/test/setup.ts"],
  },
});
