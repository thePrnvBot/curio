import { Button } from "@curio/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@curio/ui/components/dropdown-menu";
import { Skeleton } from "@curio/ui/components/skeleton";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { LogInIcon } from "lucide-react";
import type { ReactElement } from "react";
import { useState } from "react";
import { toast } from "sonner";

import { authClient } from "@/lib/auth-client";
import { resetChatRuntime } from "@/utils/chat-runtime";
import { logger } from "@/utils/logger";
import { playInteractionCue } from "@/utils/sound";

function AccountMenuContent({
  session,
}: {
  session: { user: { email: string; name?: string | null } };
}): ReactElement {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const displayName = session.user.name?.trim() || session.user.email;

  async function signOut(): Promise<void> {
    setIsSigningOut(true);
    try {
      const { error } = await authClient.signOut();
      if (error === null) {
        playInteractionCue("close", { emphasis: "subtle" });
        resetChatRuntime();
        queryClient.clear();
        await navigate({ to: "/" });
      } else {
        logger.warn("Sign out request failed", error);
        toast.error(
          error.message || error.statusText || "Couldn't sign out. Try again."
        );
      }
    } catch (error: unknown) {
      logger.warn("Sign out failed unexpectedly", error);
      toast.error("Couldn't sign out. Check your connection and try again.");
    }
    setIsSigningOut(false);
  }

  return (
    <DropdownMenuContent className="bg-card">
      <DropdownMenuGroup>
        {/* Signed-in identity: inert text, not a menu item pretending to be
          one. Menu items announce themselves as actionable; the email is
          informational. */}
        <div className="px-2 pt-1.5 pb-1 text-left">
          <p className="text-foreground truncate text-[13px] font-medium">
            {displayName}
          </p>
          <p className="text-muted-foreground truncate text-xs">
            {session.user.email}
          </p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={isSigningOut}
          variant="destructive"
          onClick={() => {
            if (!isSigningOut) {
              void signOut();
            }
          }}
        >
          {isSigningOut ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </DropdownMenuContent>
  );
}

export default function UserMenu({
  compact = false,
}: {
  /** Mobile-dock variant: a fixed-diameter circular trigger so the dock's
   * total width is constant, and the pending skeleton never shifts it. */
  compact?: boolean;
}) {
  const { data: session, isPending } = authClient.useSession();

  if (isPending) {
    return compact ? (
      <Skeleton className="size-7 rounded-full" />
    ) : (
      <Skeleton className="h-7 w-24 rounded-full" />
    );
  }

  if (!session) {
    if (compact) {
      // Fixed footprint (size-7) like every other dock element, so the
      // dock's width stays deterministic regardless of auth state. The
      // render prop puts button styling on the link itself instead of
      // nesting a button inside an anchor.
      return (
        <Button
          aria-label="Sign in"
          className="rounded-full"
          render={<Link to="/login" />}
          size="icon"
          variant="outline"
        >
          <LogInIcon aria-hidden="true" />
        </Button>
      );
    }
    return (
      <Button
        className="rounded-full"
        render={<Link to="/login" />}
        variant="outline"
      >
        Sign In
      </Button>
    );
  }

  const displayName = session.user.name?.trim() || session.user.email;

  if (compact) {
    // A 1.75rem circle with the name's initial: same fixed footprint as the
    // dock's other elements. Its dropdown is anchored to the circle and
    // keeps the library's own min-width floor for the email content.
    const initial = (session.user.name?.trim() || session.user.email)
      .slice(0, 1)
      .toUpperCase();
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label="Open account menu"
              className="rounded-full font-semibold"
              size="icon"
              variant="outline"
            >
              {initial}
            </Button>
          }
        />
        <AccountMenuContent session={session} />
      </DropdownMenu>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            aria-label="Open account menu"
            className="max-w-40 min-w-32 truncate rounded-full"
            variant="outline"
          />
        }
      >
        {displayName}
      </DropdownMenuTrigger>
      <AccountMenuContent session={session} />
    </DropdownMenu>
  );
}
