import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";
import tanstack from "ultracite/oxlint/tanstack";

export default defineConfig({
  extends: [core, react, tanstack],
  ignorePatterns: [
    ...(core.ignorePatterns ?? []),
    "apps/web/.tanstack/**",
    "apps/web/.vinxi/**",
    "packages/db/src/schema/auth.ts",
    // Vendored checkout that is not part of the workspace source.
    "artifact-server/**",
  ],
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
      // input-group.tsx implements the upstream shadcn pattern of a
      // click-to-focus proxy container (role="group"). The keyboard
      // equivalent is implemented (Enter/Space focuses the control);
      // this rule fires on the container interaction pattern itself.
      files: ["packages/ui/src/components/input-group.tsx"],
      rules: {
        "jsx-a11y/no-noninteractive-element-interactions": "off",
      },
    },
    {
      // Vendored AI Elements components follow upstream shadcn/AI Elements
      // patterns that intentionally use bitflags, callbacks, refs-in-render
      // and effect-driven open state. Keep the rules off ONLY for this folder.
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
      // TanStack Start route files define the Route object before the
      // component it references; the generator requires this layout and the
      // referenced functions are hoisted declarations, not TDZ accessors.
      files: ["apps/web/src/routes/**"],
      rules: {
        "eslint/no-use-before-define": "off",
      },
    },
    {
      // FNV-1a is bitwise by definition; the disable-next-line in the file
      // covers it, but a scoped override keeps the intent at config level.
      files: ["packages/ui/src/lib/hash.ts"],
      rules: {
        "eslint/no-bitwise": "off",
      },
    },
    {
      // Canned shadcn preset components (applied via `shadcn apply --preset`)
      // ship upstream styling patterns that conflict with repo lint rules.
      files: ["packages/ui/src/components/**"],
      rules: {
        "import/consistent-type-specifier-style": "off",
        "jsx-a11y/prefer-tag-over-role": "off",
        "unicorn/prefer-export-from": "off",
      },
    },
  ],
});
