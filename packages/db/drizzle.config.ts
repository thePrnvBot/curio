import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";
import { defineConfig } from "drizzle-kit";
import { z } from "zod";

// The canonical DATABASE_URL lives with the web app — the same env the
// server boots from. A standalone checkout of this package can keep a
// package-local .env instead, so resolve whichever exists rather than
// depending on a sibling app being present.
const webEnvPath = fileURLToPath(
  new URL("../../apps/web/.env", import.meta.url)
);
const localEnvPath = fileURLToPath(new URL(".env", import.meta.url));
dotenv.config({ path: existsSync(webEnvPath) ? webEnvPath : localEnvPath });

const env = z
  .object({
    DATABASE_URL: z.string().min(1),
  })
  .parse(process.env);

export default defineConfig({
  schema: "./src/schema/index.ts",
  out: "./src/migrations",
  dialect: "postgresql",
  schemaFilter: ["public"],
  dbCredentials: {
    url: env.DATABASE_URL,
  },
});
