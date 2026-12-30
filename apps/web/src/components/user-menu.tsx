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
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const trimmedName = session.user.name?.trim();

  const displayName =
    trimmedName !== undefined && trimmedName !== ""
      ? trimmedName
      : session.user.email;


  async function signOut() {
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
        let errorMessage = error.statusText ?? "";

        if (error.message !== undefined && error.message !== "") {
          errorMessage = error.message;
        }

        toast.error(
          errorMessage === "" ? "Couldn't sign out. Try again." : errorMessage
        );
      }
    } catch (error: unknown) {
      logger.warn("Sign out failed unexpectedly", error);
      toast.error("Couldn't sign out. Check your connection and try again.");
    }

    setIsSigningOut(false);
  }

  return (
    <DropdownMenuContent>
      <DropdownMenuGroup>
        <div className="px-2 pt-1.5 pb-1 text-left">
          <p className="text-foreground truncate text-sm font-medium">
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
      <Skeleton className="size-7" rounding="full" />
    ) : (
      <Skeleton className="h-7 w-24" rounding="full" />
    );
  }

  if (!session) {
    if (compact) {
      return (
        <Button
          aria-label="Sign in"
          render={<Link to="/login" />}
          rounding="circle"
          size="icon"
          variant="outline"
        >
          <LogInIcon aria-hidden="true" />
        </Button>
      );
    }

    return (
      <Button
        render={<Link to="/login" />}
        rounding="circle"
        variant="outline"
      >
        Sign In
      </Button>
    );
  }

  const userTrimmedName = session.user.name?.trim();

  const displayName =
    userTrimmedName !== undefined && userTrimmedName !== ""
      ? userTrimmedName
      : session.user.email;

  if (compact) {
    const initial = displayName.slice(0, 1).toUpperCase();

    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label="Open account menu"
              rounding="circle"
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
            className="max-w-40 min-w-32"
            rounding="circle"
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
