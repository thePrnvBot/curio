import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import type { Database } from "@curio/db";
import * as schema from "@curio/db/schema/auth";
import { betterAuth } from "better-auth";
import { tanstackStartCookies } from "better-auth/tanstack-start";

export interface AuthConfig {
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
}

/** Session lifetime: 7 days, refreshed once a day while in use. */
const SESSION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 7;
const SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24;

export function createAuth(env: AuthConfig, database: Database) {
  return betterAuth({
    database: drizzleAdapter(database, {
      provider: "pg",
      schema,
    }),
    trustedOrigins: [env.BETTER_AUTH_URL],
    emailAndPassword: {
      enabled: true,
      /**
       * Self-hosted default: Curio ships without SMTP wiring, so the reset
       * link is written to the server log instead of being emailed. The
       * operator reads the log, hands the link to the account owner, and the
       * link itself expires after an hour. To send real mail, replace this
       * callback with your own delivery (nodemailer, Resend, ...): it
       * receives `{ user, url, token }` and should return a promise.
       */
      sendResetPassword:
        // oxlint-disable-next-line require-await -- better-auth requires a Promise<void> callback; the log-only default has nothing to await
        async ({ user, url }) => {
          console.info(
            [
              "",
              "──────────────────────────────────────────────────────────────",
              "Password reset requested",
              `Account: ${user.email}`,
              "Open this link to choose a new password (valid 1 hour):",
              url,
              "──────────────────────────────────────────────────────────────",
              "",
            ].join("\n")
          );
        },
    },
    user: {
      // The settings page lets the account owner delete their own account.
      // Chats, courses and lessons reference the user row with ON DELETE
      // CASCADE, so removing the user purges their learning history with
      // the account itself.
      deleteUser: {
        enabled: true,
      },
    },
    session: {
      expiresIn: SESSION_EXPIRES_IN_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
    },
    rateLimit: {
      // Explicit so the limits hold in development too, not just in
      // production. The window below is the general default; the email
      // sign-in and sign-up paths get their own, stricter rules.
      enabled: true,
      window: 10,
      max: 100,
      customRules: {
        // 10 sign-in attempts per minute per IP.
        "/sign-in/email": { window: 60, max: 10 },
        // 5 account creations per minute per IP.
        "/sign-up/email": { window: 60, max: 5 },
      },
    },
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    plugins: [tanstackStartCookies()],
  });
}

export type Session = ReturnType<typeof createAuth>["$Infer"]["Session"];
