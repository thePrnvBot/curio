import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: ["packages/*/vitest.config.ts", "apps/web/vitest.config.ts"],
    coverage: {
      // Informational today; thresholds land once the coverage push is
      // measured. Generated route trees, build output, and vendored upstream
      // components are excluded so the number reflects Curio-owned logic.
      provider: "v8",
      include: ["packages/*/src/**/*.{ts,tsx}", "apps/web/src/**/*.{ts,tsx}"],
      exclude: [
        "packages/ui/src/components/**",
        "packages/db/src/schema/auth.ts",
        "apps/web/src/routeTree.gen.ts",
        "apps/web/src/test/**",
        "**/*.test.{ts,tsx}",
        "**/*.config.{ts,mts}",
        "**/dist/**",
      ],
      reportsDirectory: "coverage",
      // Regression floors, measured from the current suite. UI routes and
      // presentational components are exercised through their pure helpers
      // rather than rendered wholesale, so the global floor tracks the
      // workspace as a whole while the core-logic globs hold a higher bar.
      thresholds: {
        lines: 38,
        statements: 38,
        branches: 35,
        functions: 30,
        "packages/api/src/domain/**": {
          lines: 85,
          statements: 85,
          branches: 80,
          functions: 65,
        },
        "packages/api/src/infrastructure/rabbit-hole/**": {
          lines: 82,
          statements: 83,
          branches: 65,
          functions: 85,
        },
        "packages/ui/src/lib/**": {
          lines: 90,
          statements: 90,
          branches: 60,
          functions: 90,
        },
      },
    },
  },
});
