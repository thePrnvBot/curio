import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";
import { defineConfig } from "drizzle-kit";
import { z } from "zod";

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
