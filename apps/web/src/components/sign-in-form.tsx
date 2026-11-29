import { Button } from "@curio/ui/components/button";
import { Input } from "@curio/ui/components/input";
import { Label } from "@curio/ui/components/label";
import { useForm } from "@tanstack/react-form";
import { useNavigate } from "@tanstack/react-router";
import { SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { authClient } from "@/lib/auth-client";
import { playInteractionCue } from "@/utils/sound";

import Loader from "./loader";

export default function SignInForm({
  onForgotPassword,
  onSwitchToSignUp,
  redirectTo,
}: {
  /** Switches /login?mode=reset; the URL keeps the redirect param. */
  onForgotPassword: () => void;
  onSwitchToSignUp: () => void;
  /** Same-origin destination captured before login; null means /chat. */
  redirectTo: string | null;
}) {
  const navigate = useNavigate();
  const { isPending } = authClient.useSession();

  const form = useForm({
    defaultValues: {
      email: "",
      password: "",
    },
    onSubmit: async ({ value }) => {
      await authClient.signIn.email(
        {
          email: value.email,
          password: value.password,
        },
        {
          onError: (error) => {
            playInteractionCue("error", { emphasis: "subtle" });
            toast.error(error.error.message || error.error.statusText);
          },
          onSuccess: () => {
            playInteractionCue("success", { emphasis: "subtle" });
            // Deep links survive the detour: land where the learner was
            // headed instead of always resetting to /chat.
            navigate({
              href: redirectTo ?? "/chat",
            });
            toast.success("Sign in successful");
          },
        }
      );
    },
    validators: {
      onSubmit: z.object({
        email: z.email("Invalid email address"),
        password: z.string().min(8, "Password must be at least 8 characters"),
      }),
    },
  });

  if (isPending) {
    return <Loader />;
  }

  return (
    <div className="mx-auto flex min-h-[calc(100svh-4rem)] w-full max-w-sm flex-col justify-center px-6 py-12">
      <div className="mb-7 flex flex-col items-center gap-2 text-center">
        <span className="border-border bg-card text-foreground mb-1 flex size-10 items-center justify-center rounded-xl border shadow-xs">
          <SparklesIcon aria-hidden="true" className="size-4" />
        </span>
        <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.025em]">
          Welcome back
        </h1>
        <p className="text-muted-foreground text-[13px]">
          Sign in to keep learning.
        </p>
      </div>

      <div className="surface-card p-6">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            form.handleSubmit();
          }}
        >
          <div>
            <form.Field name="email">
              {(field) => (
                <div className="space-y-2">
                  <Label htmlFor={field.name}>Email</Label>
                  <Input
                    aria-describedby={
                      field.state.meta.errors.length > 0
                        ? `${field.name}-error`
                        : undefined
                    }
                    aria-invalid={field.state.meta.errors.length > 0}
                    autoComplete="email"
                    id={field.name}
                    name={field.name}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                    type="email"
                    value={field.state.value}
                  />
                  {field.state.meta.errors.map((error, errorIndex) => (
                    <p
                      className="text-destructive text-sm"
                      id={`${field.name}-error`}
                      key={`${field.name}-error-${errorIndex}`}
                    >
                      {error?.message}
                    </p>
                  ))}
                </div>
              )}
            </form.Field>
          </div>

          <div>
            <form.Field name="password">
              {(field) => (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor={field.name}>Password</Label>
                    <Button
                      className="text-muted-foreground hover:text-foreground h-auto px-0 text-xs underline-offset-2 hover:underline"
                      onClick={() => {
                        playInteractionCue("tap", { emphasis: "subtle" });
                        onForgotPassword();
                      }}
                      size="sm"
                      type="button"
                      variant="link"
                    >
                      Forgot password?
                    </Button>
                  </div>
                  <Input
                    aria-describedby={
                      field.state.meta.errors.length > 0
                        ? `${field.name}-error`
                        : undefined
                    }
                    aria-invalid={field.state.meta.errors.length > 0}
                    autoComplete="current-password"
                    id={field.name}
                    name={field.name}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                    type="password"
                    value={field.state.value}
                  />
                  {field.state.meta.errors.map((error, errorIndex) => (
                    <p
                      className="text-destructive text-sm"
                      id={`${field.name}-error`}
                      key={`${field.name}-error-${errorIndex}`}
                    >
                      {error?.message}
                    </p>
                  ))}
                </div>
              )}
            </form.Field>
          </div>

          <form.Subscribe
            selector={(state) => ({
              canSubmit: state.canSubmit,
              isSubmitting: state.isSubmitting,
            })}
          >
            {({ canSubmit, isSubmitting }) => (
              <Button
                type="submit"
                className="w-full"
                disabled={!canSubmit || isSubmitting}
              >
                {isSubmitting ? "Signing in…" : "Sign in"}
              </Button>
            )}
          </form.Subscribe>
        </form>
      </div>

      <div className="mt-5 text-center">
        <Button
          size="sm"
          variant="link"
          onClick={() => {
            playInteractionCue("tap", { emphasis: "subtle" });
            onSwitchToSignUp();
          }}
        >
          Need an account? Sign up
        </Button>
      </div>
    </div>
  );
}
