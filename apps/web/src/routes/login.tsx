import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";

import ForgotPasswordForm from "@/components/forgot-password-form";
import SignInForm from "@/components/sign-in-form";
import SignUpForm from "@/components/sign-up-form";
import { sanitizeRedirectTarget } from "@/utils/links";
import { createRouteHead } from "@/utils/route-head";

/**
 * Login modes live in the URL, so they survive a refresh and every state
 * ("Forgot password?", the reset token hand-off, sign-up) is deep-linkable.
 */
const loginSearchSchema = z.object({
  mode: z.enum(["signin", "signup", "reset"]).optional(),
  /** Where to go after a successful sign-in; validated same-origin. */
  redirect: z.string().optional(),
  /** Hand-off token from the reset link; only read in `reset` mode. */
  token: z.string().optional(),
});

export const Route = createFileRoute("/login")({
  component: RouteComponent,
  validateSearch: loginSearchSchema,
  head: createRouteHead({
    description:
      "Sign in to Curio to pick up where you left off — your chats, courses and progress are waiting.",
    title: "Sign in",
  }),
});

function RouteComponent() {
  const { mode, redirect, token } = Route.useSearch();
  const navigate = useNavigate({ from: "/login" });

  // Only a validated same-origin destination is ever followed; anything
  // else (absolute URL, protocol-relative, malformed) falls back to /chat.
  const redirectTo = sanitizeRedirectTarget(redirect);

  function switchMode(next: "signin" | "signup" | "reset"): void {
    void navigate({
      search: (previous) => ({
        ...previous,
        mode: next,
        // The token belongs to the reset hand-off; drop it when leaving.
        token: next === "reset" ? previous.token : undefined,
      }),
      to: "/login",
    });
  }

  if (mode === "reset") {
    return (
      <ForgotPasswordForm
        onBackToSignIn={() => {
          switchMode("signin");
        }}
        redirectTo={redirectTo}
        token={token}
      />
    );
  }

  if (mode === "signup") {
    return (
      <SignUpForm
        onSwitchToSignIn={() => {
          switchMode("signin");
        }}
        redirectTo={redirectTo}
      />
    );
  }

  return (
    <SignInForm
      onForgotPassword={() => {
        switchMode("reset");
      }}
      onSwitchToSignUp={() => {
        switchMode("signup");
      }}
      redirectTo={redirectTo}
    />
  );
}
