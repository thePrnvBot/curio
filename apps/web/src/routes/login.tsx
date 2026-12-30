import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";

import ForgotPasswordForm from "@/components/forgot-password-form";
import SignInForm from "@/components/sign-in-form";
import SignUpForm from "@/components/sign-up-form";
import { sanitizeRedirectTarget } from "@/utils/links";
import { createRouteHead } from "@/utils/route-head";

const loginSearchSchema = z.object({
  mode: z.enum(["signin", "signup", "reset"]).optional(),
  redirect: z.string().optional(),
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

  const redirectTo = sanitizeRedirectTarget(redirect);

  if (mode === "reset") {
    return (
      <ForgotPasswordForm
        onBackToSignIn={() => {
          void navigate({
            search: (previous) => ({
              ...previous,
              mode: "signin",
              token: undefined,
            }),
            to: "/login",
          });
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
          void navigate({
            search: (previous) => ({
              ...previous,
              mode: "signin",
              token: undefined,
            }),
            to: "/login",
          });
        }}
        redirectTo={redirectTo}
      />
    );
  }

  return (
    <SignInForm
      onForgotPassword={() => {
        void navigate({
          search: (previous) => ({
            ...previous,
            mode: "reset",
            token: previous.token,
          }),
          to: "/login",
        });
      }}
      onSwitchToSignUp={() => {
        void navigate({
          search: (previous) => ({
            ...previous,
            mode: "signup",
            token: undefined,
          }),
          to: "/login",
        });
      }}
      redirectTo={redirectTo}
    />
  );
}
