import "dotenv/config";
import { z } from "zod";

export const ENV = z
  .object({
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),
    DATABASE_URL: z.string().min(1),
    AI_BASE_URL: z.url(),
    AI_API_KEY: z.string().min(1),
    AI_MODEL: z.string().min(1),
    AI_PROTOCOL: z
      .enum(["chat-completions", "responses"])
      .default("chat-completions"),
    AI_STRUCTURED_OUTPUTS: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),
    MODEL_SETTINGS_ENCRYPTION_KEY: z.string().min(32).optional(),
  })
  .parse(process.env);
