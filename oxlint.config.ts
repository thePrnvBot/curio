import { defineConfig } from "oxlint";
import antiSlop from "ultracite/oxlint/anti-slop";
import core from "ultracite/oxlint/core";
import drizzle from "ultracite/oxlint/drizzle";
import drizzleJsPlugins from "ultracite/oxlint/drizzle/js-plugins";
import { jsPluginSettings, selectJsPlugins } from "ultracite/oxlint/js-plugins";
import landmines from "ultracite/oxlint/landmines";
import react from "ultracite/oxlint/react";
import shadcn from "ultracite/oxlint/shadcn";
import tanstack from "ultracite/oxlint/tanstack";
import tanstackJsPlugins from "ultracite/oxlint/tanstack/js-plugins";

const jsPlugins = selectJsPlugins(["github", "react-doctor"]);

export default defineConfig({
  env: core.env,
  extends: [
    core,
    react,
    tanstack,
    drizzle,
    jsPlugins,
    tanstackJsPlugins,
    drizzleJsPlugins,
    shadcn,
    landmines,
    antiSlop,
  ],
  ignorePatterns: [
    ...(core.ignorePatterns ?? []),
    "apps/web/.tanstack/**",
    "apps/web/.vinxi/**",
    "packages/db/src/schema/auth.ts",
    "artifact-server/**",
  ],
  jsPlugins: [
    ...jsPlugins.jsPlugins,
    ...drizzleJsPlugins.jsPlugins,
    ...shadcn.jsPlugins,
    ...landmines.jsPlugins,
  ],
  options: { typeAware: true },
  settings: jsPluginSettings,
  rules: {
    "eslint/func-style": "off",
    "react/function-component-definition": "off",
  },
  overrides: [
    {
      files: ["packages/db/src/schema/index.ts"],
      rules: {
        "oxc/no-barrel-file": "off",
      },
    },
    {
      files: ["packages/ui/src/components/input-group.tsx"],
      rules: {
        "jsx-a11y/no-noninteractive-element-interactions": "off",
      },
    },
    {
      files: ["packages/ui/src/components/ai-elements/**"],
      rules: {
        "eslint/no-bitwise": "off",
        "eslint/no-empty-function": "off",
        "promise/avoid-new": "off",
        "promise/prefer-await-to-callbacks": "off",
        "promise/prefer-await-to-then": "off",
        "react-hooks/set-state-in-effect": "off",
        "react/refs": "off",
        "unicorn/prefer-add-event-listener": "off",
      },
    },
    {
      files: ["apps/web/src/routes/**"],
      rules: {
        "eslint/no-use-before-define": "off",
      },
    },
    {
      files: ["packages/ui/src/lib/hash.ts"],
      rules: {
        "eslint/no-bitwise": "off",
      },
    },
    {
      files: ["packages/ui/src/components/**"],
      rules: {
        "import/consistent-type-specifier-style": "off",
        "jsx-a11y/prefer-tag-over-role": "off",
        "unicorn/prefer-export-from": "off",
      },
    },
  ],
});
