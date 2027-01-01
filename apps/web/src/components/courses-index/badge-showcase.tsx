import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LoaderIcon, PencilIcon, TrophyIcon, XIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { SectionHeader } from "@/components/page-layout";
import { playInteractionCue } from "@/utils/sound";
import { useTRPC } from "@/utils/trpc";

import type { CourseBadgeView } from "./section-shared";

/** Earned medal row, or an invite to earn the first one. The pencil at the
 * header's right end toggles an edit mode that lets each badge be removed. */
export function BadgeShowcaseSection({
  badges,
  empty,
}: {
  badges: readonly CourseBadgeView[];
  empty: ReactNode;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [isEditing, setIsEditing] = useState(false);
  const [deletingBadgeId, setDeletingBadgeId] = useState<string | null>(null);
  const deleteBadge = useMutation(trpc.courses.deleteBadge.mutationOptions());

  function removeBadge(badgeId: string, badgeLabel: string) {
    setDeletingBadgeId(badgeId);
    deleteBadge.mutate(
      { badgeId },
      {
        onError: (mutationError) => {
          setDeletingBadgeId(null);
          toast.error(mutationError.message);
        },
        onSuccess: () => {
          setDeletingBadgeId(null);
          void queryClient.invalidateQueries({
            queryKey: trpc.courses.pathKey(),
          });
          playInteractionCue("close", { emphasis: "strong" });
          toast.success(`Badge "${badgeLabel}" removed`);

          if (badges.length <= 1) {
            setIsEditing(false);
          }
        },
      }
    );
  }

  const canEdit = badges.length > 0;
  const isEditingActive = isEditing && canEdit;

  const badgeContent: ReactNode =
    badges.length > 0 ? (
      <div className="surface-card p-5">
        <div className="flex flex-wrap gap-x-7 gap-y-5">
          {badges.map((badge) => (
            <div
              className="relative flex w-16 flex-col items-center gap-2 text-center"
              key={badge.id}
            >
              <span className="bg-secondary text-primary flex size-14 items-center justify-center rounded-2xl">
                <TrophyIcon className="size-5" aria-hidden="true" />
              </span>
              <span className="text-foreground line-clamp-2 text-xs leading-tight font-medium break-words">
                {badge.label}
              </span>
              {isEditingActive ? (
                <button
                  aria-busy={deletingBadgeId === badge.id}
                  aria-label={`Delete badge ${badge.label}`}
                  className={`${deletingBadgeId === badge.id ? "bg-background border-destructive/50 text-destructive" : "bg-background hover:bg-destructive hover:text-destructive-foreground hover:border-destructive"} focus-visible:ring-ring absolute -top-2 -right-2 flex size-7 items-center justify-center rounded-full border shadow-xs transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60`}
                  disabled={deleteBadge.isPending}
                  onClick={() => {
                    removeBadge(badge.id, badge.label);
                  }}
                  type="button"
                >
                  {deletingBadgeId === badge.id ? (
                    <LoaderIcon
                      aria-hidden="true"
                      className="size-3.5 animate-spin"
                    />
                  ) : (
                    <XIcon aria-hidden="true" className="size-3.5" />
                  )}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    ) : (
      empty
    );

  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-3">
        <SectionHeader className="mb-0">Badge showcase</SectionHeader>
        {canEdit ? (
          <button
            aria-pressed={isEditingActive}
            className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            disabled={deleteBadge.isPending}
            onClick={() => {
              playInteractionCue("toggle");
              deleteBadge.reset();
              setIsEditing((currentlyEditing) => !currentlyEditing);
            }}
            type="button"
          >
            <PencilIcon aria-hidden="true" className="size-3.5" />
            {isEditingActive ? "Done" : "Edit"}
          </button>
        ) : null}
      </div>
      {badgeContent}
      {deleteBadge.isError && !deleteBadge.isPending ? (
        <p className="text-destructive mt-3 text-xs break-words" role="alert">
          {`Could not remove badge: ${deleteBadge.error.message}`}
        </p>
      ) : null}
    </section>
  );
}
