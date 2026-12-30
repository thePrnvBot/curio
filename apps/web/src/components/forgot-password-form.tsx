import { Button } from "@curio/ui/components/button";
import { Input } from "@curio/ui/components/input";
import { Label } from "@curio/ui/components/label";
import { useForm } from "@tanstack/react-form";
import { KeyRoundIcon, MailIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { authClient } from "@/lib/auth-client";
import { playInteractionCue } from "@/utils/sound";

function RequestResetForm({
  onBackToSignIn,
  redirectTo,
}: {
  onBackToSignIn: () => void;
  redirectTo: string | null;
}) {
  const [requestedEmail, setRequestedEmail] = useState<string | null>(null);

  const form = useForm({
    defaultValues: {
      email: "",
    },
    onSubmit: async ({ value }) => {
      const callback =
        redirectTo === null
          ? "/login?mode=reset"
          : `/login?mode=reset&redirect=${encodeURIComponent(redirectTo)}`;

      const { error } = await authClient.requestPasswordReset({
        email: value.email,
        redirectTo: callback,
      });

      if (error !== null) {
        playInteractionCue("error", { emphasis: "subtle" });
        toast.error(
          error.message !== undefined && error.message !== ""
            ? error.message
            : (error.statusText ?? "")
        );

        return;
      }

      playInteractionCue("success", { emphasis: "subtle" });
      setRequestedEmail(value.email);
    },
    validators: {
      onSubmit: z.object({
        email: z.email("Enter a valid email address"),
      }),
    },
  });

  return (
    <div className="mx-auto flex min-h-[calc(100svh-4rem)] w-full max-w-sm flex-col justify-center px-6 py-12">
      <div className="mb-7 flex flex-col items-center gap-2 text-center">
        <span className="border-border bg-card text-foreground mb-1 flex size-10 items-center justify-center rounded-xl border shadow-xs">
          <MailIcon aria-hidden="true" className="size-4" />
        </span>
        <h1 className="text-2xl leading-tight font-semibold">
          Reset your password
        </h1>
        <p className="text-muted-foreground text-sm">
          Enter your account email and Curio creates a reset link.
        </p>
      </div>

      <div className="surface-card p-6">
        {requestedEmail === null ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void form.handleSubmit();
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
                      onChange={(event) =>{
                        field.handleChange(event.target.value); }
                      }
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
                  {isSubmitting ? "Creating reset link…" : "Create reset link"}
                </Button>
              )}
            </form.Subscribe>
          </form>
        ) : (
          <div className="space-y-3 text-center">
            <p className="text-sm leading-6">
              If an account exists for{" "}
              <span className="text-foreground font-medium">
                {requestedEmail}
              </span>
              , a reset link has been created. It expires in one hour.
            </p>
            <p className="text-muted-foreground text-sm leading-6">
              This Curio server delivers reset links through the server log by
              default. Ask the operator who runs this deployment for the link,
              or request a new one after they add email delivery.
            </p>
          </div>
        )}
      </div>

      <div className="mt-5 text-center">
        <Button
          size="sm"
          variant="link"
          onClick={() => {
            playInteractionCue("tap", { emphasis: "subtle" });
            onBackToSignIn();
          }}
        >
          Back to sign in
        </Button>
      </div>
    </div>
  );
}

function SetNewPasswordForm({
  onBackToSignIn,
  token,
}: {
  onBackToSignIn: () => void;
  token: string;
}) {
  const form = useForm({
    defaultValues: {
      confirmPassword: "",
      newPassword: "",
    },
    onSubmit: async ({ value }) => {
      const { error } = await authClient.resetPassword({
        newPassword: value.newPassword,
        token,
      });

      if (error !== null) {
        playInteractionCue("error", { emphasis: "subtle" });
        let errorMessage = error.statusText ?? "";

        if (error.code === "INVALID_TOKEN") {
          errorMessage =
            "This reset link has expired. Request a new one and try again.";
        } else if (error.message !== undefined && error.message !== "") {
          errorMessage = error.message;
        }

        toast.error(errorMessage);

        return;
      }

      playInteractionCue("success", { emphasis: "subtle" });
      toast.success("Password updated. Sign in with your new password.");
      onBackToSignIn();
    },
    validators: {
      onSubmit: z
        .object({
          confirmPassword: z.string(),
          newPassword: z
            .string()
            .min(8, "Password must be at least 8 characters"),
        })
        .refine((values) => values.newPassword === values.confirmPassword, {
          error: "Passwords do not match",
          path: ["confirmPassword"],
        }),
    },
  });

  return (
    <div className="mx-auto flex min-h-[calc(100svh-4rem)] w-full max-w-sm flex-col justify-center px-6 py-12">
      <div className="mb-7 flex flex-col items-center gap-2 text-center">
        <span className="border-border bg-card text-foreground mb-1 flex size-10 items-center justify-center rounded-xl border shadow-xs">
          <KeyRoundIcon aria-hidden="true" className="size-4" />
        </span>
        <h1 className="text-2xl leading-tight font-semibold">
          Choose a new password
        </h1>
        <p className="text-muted-foreground text-sm">
          Your reset link is valid — pick something you will remember.
        </p>
      </div>

      <div className="surface-card p-6">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void form.handleSubmit();
          }}
        >
          <div>
            <form.Field name="newPassword">
              {(field) => (
                <div className="space-y-2">
                  <Label htmlFor={field.name}>New password</Label>
                  <Input
                    aria-describedby={
                      field.state.meta.errors.length > 0
                        ? `${field.name}-error`
                        : undefined
                    }
                    aria-invalid={field.state.meta.errors.length > 0}
                    autoComplete="new-password"
                    id={field.name}
                    name={field.name}
                    onBlur={field.handleBlur}
                    onChange={(event) =>{  field.handleChange(event.target.value); }}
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

          <div>
            <form.Field name="confirmPassword">
              {(field) => (
                <div className="space-y-2">
                  <Label htmlFor={field.name}>Confirm new password</Label>
                  <Input
                    aria-describedby={
                      field.state.meta.errors.length > 0
                        ? `${field.name}-error`
                        : undefined
                    }
                    aria-invalid={field.state.meta.errors.length > 0}
                    autoComplete="new-password"
                    id={field.name}
                    name={field.name}
                    onBlur={field.handleBlur}
                    onChange={(event) =>{  field.handleChange(event.target.value); }}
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
                {isSubmitting ? "Updating password…" : "Update password"}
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
            onBackToSignIn();
          }}
        >
          Back to sign in
        </Button>
      </div>
    </div>
  );
}

/**
 * Two-step recovery, both reachable by deep link (/login?mode=reset):
 *
 * 1. No token: ask for the account email. Curio's self-hosted default has
 *    no SMTP wiring, so the reset link is printed to the server log; the
 *    confirmation says so instead of pretending an email was sent.
 * 2. Token present: the reset link redirected here with a one-hour token;
 *    this step chooses the new password.
 */
export default function ForgotPasswordForm({
  onBackToSignIn,
  redirectTo,
  token,
}: {
  onBackToSignIn: () => void;
  /** Same-origin destination to keep after recovery; null means none. */
  redirectTo: string | null;
  /** Present when the reset link redirected back with a valid token. */
  token?: string | undefined;
}) {
  if (token === undefined || token === "") {
    return (
      <RequestResetForm
        onBackToSignIn={onBackToSignIn}
        redirectTo={redirectTo}
      />
    );
  }

  return <SetNewPasswordForm onBackToSignIn={onBackToSignIn} token={token} />;
}
