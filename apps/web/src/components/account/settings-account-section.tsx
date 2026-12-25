import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@curio/ui/components/alert-dialog";
import { Button } from "@curio/ui/components/button";
import { Input } from "@curio/ui/components/input";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { AtSignIcon } from "lucide-react";
import { useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { toast } from "sonner";

import { authClient } from "@/lib/auth-client";
import { resetChatRuntime } from "@/utils/chat-runtime";
import type { PublicSession } from "@/utils/public-session";
import { playInteractionCue } from "@/utils/sound";

/**
 * Account management in the settings row idiom: display name, password,
 * sessions and deletion. The row layout mirrors `SettingsRow` from the
 * settings route (kept local so this section does not import the route file
 * back — the route imports this component).
 */
function AccountRow({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}): ReactElement {
  return (
    <div className="grid gap-3 py-6 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:gap-12">
      <div>
        <h3 className="text-foreground text-[13px] font-medium">{title}</h3>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Friendly copy for the two password-gated flows. */
function passwordErrorCopy(code: string | undefined): string | null {
  if (code === "INVALID_PASSWORD") {
    return "That current password is incorrect. Check it and try again.";
  }
  if (code === "CREDENTIAL_ACCOUNT_NOT_FOUND") {
    return "This account has no password set, so there is nothing to change.";
  }
  return null;
}

function ProfileRow({ session }: { session: PublicSession }): ReactElement {
  const [name, setName] = useState(session.user.name);
  const [isSaving, setIsSaving] = useState(false);

  const isDirty = name.trim() !== session.user.name && name.trim() !== "";

  async function saveName(): Promise<void> {
    setIsSaving(true);
    const { error } = await authClient.updateUser({
      name: name.trim(),
    });
    setIsSaving(false);
    if (error !== null) {
      playInteractionCue("error", { emphasis: "subtle" });
      toast.error(error.message || error.statusText);
      return;
    }
    playInteractionCue("success");
    toast.success("Name updated");
  }

  return (
    <AccountRow title="Profile">
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <span className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold">
            {(session.user.name ?? "C").slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{session.user.name}</p>
            <p className="text-muted-foreground flex items-center gap-1.5 truncate text-xs">
              <AtSignIcon className="size-3 shrink-0" aria-hidden="true" />
              {session.user.email}
            </p>
          </div>
        </div>
        <div className="flex max-w-sm items-end gap-2">
          <label className="min-w-0 flex-1" htmlFor="account-display-name">
            <span className="section-label mb-1.5 block">Display name</span>
            <Input
              aria-label="Display name"
              autoComplete="name"
              id="account-display-name"
              onChange={(event) => {
                setName(event.target.value);
              }}
              value={name}
            />
          </label>
          <Button
            disabled={!isDirty || isSaving}
            onClick={() => {
              void saveName();
            }}
            size="sm"
          >
            Save name
          </Button>
        </div>
      </div>
    </AccountRow>
  );
}

function PasswordRow(): ReactElement {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const passwordsDiffer =
    confirmPassword !== "" && newPassword !== confirmPassword;

  async function savePassword(): Promise<void> {
    setIsSaving(true);
    const { error } = await authClient.changePassword({
      currentPassword,
      newPassword,
      revokeOtherSessions: true,
    });
    setIsSaving(false);
    if (error !== null) {
      playInteractionCue("error", { emphasis: "subtle" });
      toast.error(
        passwordErrorCopy(error.code) ?? error.message ?? error.statusText
      );
      return;
    }
    playInteractionCue("success");
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    toast.success("Password updated. Other devices were signed out.");
  }

  const canSave =
    currentPassword !== "" &&
    newPassword.length >= 8 &&
    newPassword === confirmPassword &&
    !isSaving;

  return (
    <AccountRow title="Password">
      <form
        className="grid max-w-md gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave) {
            void savePassword();
          }
        }}
      >
        <p className="text-muted-foreground text-xs sm:col-span-2">
          Every other signed-in device is signed out when the password changes.
        </p>
        <label className="sm:col-span-2" htmlFor="account-current-password">
          <span className="section-label mb-1.5 block">Current password</span>
          <Input
            aria-label="Current password"
            autoComplete="current-password"
            id="account-current-password"
            onChange={(event) => {
              setCurrentPassword(event.target.value);
            }}
            type="password"
            value={currentPassword}
          />
        </label>
        <label htmlFor="account-new-password">
          <span className="section-label mb-1.5 block">New password</span>
          <Input
            aria-describedby="account-new-password-hint"
            aria-label="New password"
            autoComplete="new-password"
            id="account-new-password"
            onChange={(event) => {
              setNewPassword(event.target.value);
            }}
            type="password"
            value={newPassword}
          />
          <span
            className="text-muted-foreground mt-1 block text-[11px]"
            id="account-new-password-hint"
          >
            At least 8 characters
          </span>
        </label>
        <label htmlFor="account-confirm-password">
          <span className="section-label mb-1.5 block">
            Confirm new password
          </span>
          <Input
            aria-describedby={
              passwordsDiffer ? "account-confirm-password-error" : undefined
            }
            aria-invalid={passwordsDiffer}
            aria-label="Confirm new password"
            autoComplete="new-password"
            className="aria-invalid:border-destructive aria-invalid:ring-destructive/20"
            id="account-confirm-password"
            onChange={(event) => {
              setConfirmPassword(event.target.value);
            }}
            type="password"
            value={confirmPassword}
          />
          {passwordsDiffer ? (
            <span
              className="text-destructive mt-1 block text-[11px]"
              id="account-confirm-password-error"
            >
              Passwords do not match
            </span>
          ) : null}
        </label>
        <div className="flex items-center justify-end sm:col-span-2">
          <Button disabled={!canSave} size="sm" type="submit">
            {isSaving ? "Updating password…" : "Update password"}
          </Button>
        </div>
      </form>
    </AccountRow>
  );
}

function SessionsRow(): ReactElement {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function signOutEverywhere(): Promise<void> {
    setIsSigningOut(true);
    const { error } = await authClient.revokeSessions();
    setIsSigningOut(false);
    if (error !== null) {
      toast.error(error.message || error.statusText);
      return;
    }
    playInteractionCue("close", { emphasis: "subtle" });
    resetChatRuntime();
    queryClient.clear();
    void navigate({ to: "/" });
    toast.success("Signed out on every device");
  }

  return (
    <AccountRow title="Sessions">
      <div className="flex max-w-md flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted-foreground text-xs">
          Ends the session on every device, including this one — useful after
          using a shared computer.
        </p>
        <Button
          disabled={isSigningOut}
          onClick={() => {
            void signOutEverywhere();
          }}
          size="sm"
          variant="outline"
        >
          {isSigningOut ? "Signing out…" : "Sign out everywhere"}
        </Button>
      </div>
    </AccountRow>
  );
}

function DeleteAccountRow({
  session,
}: {
  session: PublicSession;
}): ReactElement {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function deleteAccount(): Promise<void> {
    setIsDeleting(true);
    const { error } = await authClient.deleteUser({
      password,
    });
    setIsDeleting(false);
    if (error !== null) {
      playInteractionCue("error", { emphasis: "subtle" });
      setDeleteError(
        passwordErrorCopy(error.code) ?? error.message ?? error.statusText
      );
      return;
    }
    playInteractionCue("close", { emphasis: "subtle" });
    setConfirmOpen(false);
    setPassword("");
    resetChatRuntime();
    queryClient.clear();
    void navigate({ to: "/" });
    toast.success("Account deleted");
  }

  return (
    <AccountRow title="Delete account">
      <div className="flex max-w-md flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted-foreground text-xs">
          Deleting your account removes your chats and courses permanently. This
          cannot be undone.
        </p>
        <Button
          onClick={() => {
            playInteractionCue("tap", { emphasis: "subtle" });
            setDeleteError(null);
            setConfirmOpen(true);
          }}
          size="sm"
          variant="destructive"
        >
          Delete account
        </Button>
      </div>

      <AlertDialog
        onOpenChange={(open) => {
          if (isDeleting) {
            return;
          }
          setConfirmOpen(open);
          if (!open) {
            setPassword("");
            setDeleteError(null);
          }
        }}
        open={confirmOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              Deleting your account removes your chats and courses permanently.
              There is no way to recover them afterwards.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="block" htmlFor="account-delete-password">
            <span className="section-label mb-1.5 block">
              Confirm with your password
            </span>
            <Input
              aria-describedby={
                deleteError === null ? undefined : "account-delete-error"
              }
              aria-invalid={deleteError !== null}
              aria-label="Password to confirm account deletion"
              autoComplete="current-password"
              autoFocus
              id="account-delete-password"
              onChange={(event) => {
                setPassword(event.target.value);
              }}
              placeholder={session.user.email}
              type="password"
              value={password}
            />
          </label>
          {deleteError === null ? null : (
            <p
              className="text-destructive text-sm"
              id="account-delete-error"
              role="alert"
            >
              {deleteError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={isDeleting}
              onClick={() => {
                setConfirmOpen(false);
                setPassword("");
              }}
            >
              Keep my account
            </AlertDialogCancel>
            <Button
              aria-busy={isDeleting}
              disabled={password === "" || isDeleting}
              onClick={() => {
                void deleteAccount();
              }}
              variant="destructive"
            >
              {isDeleting ? "Deleting…" : "Delete everything"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AccountRow>
  );
}

/** The full Account band: profile, password, sessions, deletion. */
export function SettingsAccountSection({
  session,
}: {
  session: PublicSession;
}): ReactElement {
  return (
    <>
      <ProfileRow session={session} />
      <PasswordRow />
      <SessionsRow />
      <DeleteAccountRow session={session} />
    </>
  );
}
