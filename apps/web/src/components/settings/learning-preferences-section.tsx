import type { CourseLessonKind } from "@curio/api/domain/course";
import {
  DEFAULT_MODULE_KINDS,
  MAX_CUSTOM_INSTRUCTIONS_LENGTH,
  sameModuleKinds,
  withModuleKindToggled,
} from "@curio/api/domain/learning-preferences";
import { Badge } from "@curio/ui/components/badge";
import { Button } from "@curio/ui/components/button";
import { Skeleton } from "@curio/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { LearningPreferencesEditor } from "@/components/settings/learning-preferences-editor";
import { playInteractionCue } from "@/utils/sound";
import { useTRPC } from "@/utils/trpc";

export function LearningPreferencesSection() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const preferencesQuery = useQuery(
    trpc.learningPreferences.get.queryOptions()
  );

  const [instructions, setInstructions] = useState("");

  const [moduleKinds, setModuleKinds] =
    useState<readonly CourseLessonKind[]>(DEFAULT_MODULE_KINDS);

  const [initialized, setInitialized] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    let frame: number | undefined;

    if (!initialized && preferencesQuery.data !== undefined) {
      frame = requestAnimationFrame(() => {
        setInitialized(true);
        setInstructions(preferencesQuery.data?.customInstructions ?? "");
        setModuleKinds(
          preferencesQuery.data?.moduleKinds ?? DEFAULT_MODULE_KINDS
        );
      });
    }

    return () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  }, [initialized, preferencesQuery.data]);

  const setMutation = useMutation(
    trpc.learningPreferences.set.mutationOptions()
  );

  if (preferencesQuery.isPending) {
    return <Skeleton className="h-20 w-full" />;
  }

  if (preferencesQuery.isError) {
    const isRetrying = preferencesQuery.isFetching;

    return (
      <div
        className="border-destructive/30 bg-destructive/5 flex min-w-0 flex-wrap items-center gap-3 rounded-xl border px-4 py-3"
        role="alert"
      >
        <p className="text-destructive min-w-0 text-xs break-words">
          Could not load your learning preferences.
        </p>
        <Button
          aria-busy={isRetrying}
          disabled={isRetrying}
          onClick={() => {
            void preferencesQuery.refetch();
          }}
          size="sm"
          variant="outline"
        >
          {isRetrying ? "Retrying…" : "Retry"}
        </Button>
      </div>
    );
  }

  if (!initialized) {
    return <Skeleton className="h-20 w-full" />;
  }

  const savedInstructions = preferencesQuery.data?.customInstructions ?? "";

  const savedModuleKinds =
    preferencesQuery.data?.moduleKinds ?? DEFAULT_MODULE_KINDS;

  const isDirty =
    instructions.trim() !== savedInstructions.trim() ||
    !sameModuleKinds(moduleKinds, savedModuleKinds);

  const isTooLong = instructions.length > MAX_CUSTOM_INSTRUCTIONS_LENGTH;

  function savePreferences() {
    setMutation.mutate(
      { customInstructions: instructions, moduleKinds: [...moduleKinds] },
      {
        onError: (mutationError) => {
          toast.error(mutationError.message);
        },
        onSuccess: (saved) => {
          queryClient.setQueryData(
            trpc.learningPreferences.get.queryKey(),
            saved
          );
          setInstructions(saved.customInstructions);
          setModuleKinds(saved.moduleKinds);
          setIsEditing(false);
          playInteractionCue("success");
          toast.success("Learning preferences saved");
        },
      }
    );
  }

  function cancelEditing() {
    setMutation.reset();
    setInstructions(preferencesQuery.data?.customInstructions ?? "");
    setModuleKinds(preferencesQuery.data?.moduleKinds ?? DEFAULT_MODULE_KINDS);
    setIsEditing(false);
  }

  return isEditing ? (
    <div className="space-y-3">
      {setMutation.isError ? (
        <p className="text-destructive text-xs break-words" role="alert">
          {`Could not save your preferences: ${setMutation.error.message}`}
        </p>
      ) : null}
      <LearningPreferencesEditor
        instructions={instructions}
        isDirty={isDirty}
        isPending={setMutation.isPending}
        isTooLong={isTooLong}
        moduleKinds={moduleKinds}
        onCancel={cancelEditing}
        onInstructionsChange={(value) => {
          if (setMutation.isError) {
            setMutation.reset();
          }

          setInstructions(value);
        }}
        onSave={savePreferences}
        onToggleModuleKind={(kind) => {
          if (setMutation.isError) {
            setMutation.reset();
          }

          setModuleKinds((current) => withModuleKindToggled(current, kind));
        }}
      />
    </div>
  ) : (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-muted-foreground line-clamp-2 text-sm leading-5 break-words">
          {savedInstructions.trim() === ""
            ? "No custom instructions"
            : savedInstructions}
        </p>
        <Badge variant="outline">
          {`${savedModuleKinds.length} course module${
            savedModuleKinds.length === 1 ? "" : "s"
          }`}
        </Badge>
      </div>
      <Button
        onClick={() => {
          setMutation.reset();
          setInstructions(savedInstructions);
          setModuleKinds(savedModuleKinds);
          setIsEditing(true);
        }}
        size="sm"
        variant="outline"
      >
        Edit preferences
      </Button>
    </div>
  );
}
