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

import {
  SettingsHelpTitle,
  SettingsInfoIcon,
} from "@/components/settings-help-title";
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
  description,
  title,
}: {
  children: ReactNode;
  description?: string;
  title: string;
}): ReactElement {
  return (
    <div className="grid gap-y-3 px-4 py-4 sm:px-5 sm:py-5 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] md:items-start md:gap-x-8">
      <div className="md:pt-1">
        {description === undefined ? (
          <h3 className="text-foreground text-[13px] font-medium">{title}</h3>
        ) : (
          <SettingsHelpTitle description={description} title={title} />
        )}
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

/** Keep pending flags correct even when a request rejects unexpectedly. */
async function runWhilePending(
  setPending: (pending: boolean) => void,
  action: () => Promise<void>
): Promise<void> {
  setPending(true);
  try {
    await action();
  } finally {
    setPending(false);
  }
}

function ProfileRow({ session }: { session: PublicSession }): ReactElement {
  const [name, setName] = useState(session.user.name);
  const [savedName, setSavedName] = useState(session.user.name);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const isDirty = name.trim() !== savedName && name.trim() !== "";

  function saveName(): Promise<void> {
    return runWhilePending(setIsSaving, async () => {
      try {
        const { error } = await authClient.updateUser({
          name: name.trim(),
        });
        if (error !== null) {
          playInteractionCue("error", { emphasis: "subtle" });
          toast.error(error.message || error.statusText);
          return;
        }
        playInteractionCue("success");
        setSavedName(name.trim());
        setIsEditing(false);
        toast.success("Name updated");
      } catch {
        playInteractionCue("error", { emphasis: "subtle" });
        toast.error("Couldn't update your name. Please try again.");
      }
    });
  }

  return (
    <AccountRow title="Profile">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold">
              {(savedName ?? "C").slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{savedName}</p>
              <p className="text-muted-foreground flex items-center gap-1.5 truncate text-xs">
                <AtSignIcon className="size-3 shrink-0" aria-hidden="true" />
                {session.user.email}
              </p>
            </div>
          </div>
          {isEditing ? null : (
            <Button
              onClick={() => {
                setIsEditing(true);
              }}
              size="sm"
              variant="outline"
            >
              Edit profile
            </Button>
          )}
        </div>
        {isEditing ? (
          <form
            className="flex max-w-sm flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (isDirty && !isSaving) {
                void saveName();
              }
            }}
          >
            <label className="min-w-0 flex-1" htmlFor="account-display-name">
              <span className="section-label mb-1 block">Display name</span>
              <Input
                aria-label="Display name"
                autoComplete="name"
                autoFocus
                id="account-display-name"
                onChange={(event) => {
                  setName(event.target.value);
                }}
                value={name}
              />
            </label>
            <Button
              disabled={!isDirty || isSaving}
              size="sm"
              type="submit"
            >
              Save name
            </Button>
            <Button
              disabled={isSaving}
              onClick={() => {
                setName(savedName);
                setIsEditing(false);
              }}
              size="sm"
              type="button"
              variant="ghost"
            >
              Cancel
            </Button>
          </form>
        ) : null}
      </div>
    </AccountRow>
  );
}

function PasswordRow(): ReactElement {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const passwordsDiffer =
    confirmPassword !== "" && newPassword !== confirmPassword;

  function savePassword(): Promise<void> {
    return runWhilePending(setIsSaving, async () => {
      try {
        const { error } = await authClient.changePassword({
          currentPassword,
          newPassword,
          revokeOtherSessions: true,
        });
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
        setIsEditing(false);
        toast.success("Password updated. Other devices were signed out.");
      } catch {
        playInteractionCue("error", { emphasis: "subtle" });
        toast.error("Couldn't update your password. Please try again.");
      }
    });
  }

  const canSave =
    currentPassword !== "" &&
    newPassword.length >= 8 &&
    newPassword === confirmPassword &&
    !isSaving;

  return (
    <AccountRow
      description="Every other signed-in device is signed out when the password changes."
      title="Password"
    >
      {isEditing ? (
        <form
          className="grid max-w-md gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSave) {
              void savePassword();
            }
          }}
        >
          <label className="sm:col-span-2" htmlFor="account-current-password">
            <span className="section-label mb-1 block">Current password</span>
            <Input
              aria-label="Current password"
              autoComplete="current-password"
              autoFocus
              id="account-current-password"
              onChange={(event) => {
                setCurrentPassword(event.target.value);
              }}
              type="password"
              value={currentPassword}
            />
          </label>
          <div>
            <div className="mb-1 flex h-4 items-center gap-1">
              <label
                className="section-label"
                htmlFor="account-new-password"
              >
                New password
              </label>
              <SettingsInfoIcon
                description="Use at least 8 characters."
                label="New password"
              />
            </div>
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
              className="sr-only"
              id="account-new-password-hint"
            >
              At least 8 characters
            </span>
          </div>
          <label htmlFor="account-confirm-password">
            <span className="section-label mb-1 block">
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
          <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
            <Button
              disabled={isSaving}
              onClick={() => {
                setCurrentPassword("");
                setNewPassword("");
                setConfirmPassword("");
                setIsEditing(false);
              }}
              size="sm"
              type="button"
              variant="ghost"
            >
              Cancel
            </Button>
            <Button disabled={!canSave} size="sm" type="submit">
              {isSaving ? "Updating password…" : "Update password"}
            </Button>
          </div>
        </form>
      ) : (
        <Button
          onClick={() => {
            setIsEditing(true);
          }}
          size="sm"
          variant="outline"
        >
          Change password
        </Button>
      )}
    </AccountRow>
  );
}

function SessionsRow(): ReactElement {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isSigningOut, setIsSigningOut] = useState(false);

  function signOutEverywhere(): Promise<void> {
    return runWhilePending(setIsSigningOut, async () => {
      try {
        const { error } = await authClient.revokeSessions();
        if (error !== null) {
          toast.error(error.message || error.statusText);
          return;
        }
        playInteractionCue("close", { emphasis: "subtle" });
        resetChatRuntime();
        queryClient.clear();
        void navigate({ to: "/" });
        toast.success("Signed out on every device");
      } catch {
        toast.error("Couldn't sign out on every device. Please try again.");
      }
    });
  }

  return (
    <AccountRow
      description="Ends the session on every device, including this one — useful after using a shared computer."
      title="Sessions"
    >
      <div className="flex items-center">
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

  function deleteAccount(): Promise<void> {
    return runWhilePending(setIsDeleting, async () => {
      try {
        const { error } = await authClient.deleteUser({
          password,
        });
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
      } catch {
        playInteractionCue("error", { emphasis: "subtle" });
        setDeleteError("Couldn't delete your account. Please try again.");
      }
    });
  }

  return (
    <AccountRow
      description="Deleting your account removes your chats and courses permanently. This cannot be undone."
      title="Delete account"
    >
      <div className="flex items-center">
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
