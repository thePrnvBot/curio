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
    return <Skeleton className="h-32 w-full" />;
  }

  if (preferencesQuery.isError) {
    return (
      <div className="border-border flex flex-wrap items-center gap-3 rounded-lg border border-dashed px-4 py-3">
        <p className="text-muted-foreground text-xs">
          Could not load your learning preferences.
        </p>
        <Button
          onClick={() => {
            void preferencesQuery.refetch();
          }}
          size="sm"
          variant="outline"
        >
          Retry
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
    setInstructions(preferencesQuery.data?.customInstructions ?? "");
    setModuleKinds(
      preferencesQuery.data?.moduleKinds ?? DEFAULT_MODULE_KINDS
    );
    setIsEditing(false);
  }

  return isEditing ? (
    <LearningPreferencesEditor
      instructions={instructions}
      isDirty={isDirty}
      isPending={setMutation.isPending}
      isTooLong={isTooLong}
      moduleKinds={moduleKinds}
      onCancel={cancelEditing}
      onInstructionsChange={setInstructions}
      onSave={savePreferences}
      onToggleModuleKind={(kind) => {
        setModuleKinds((current) => withModuleKindToggled(current, kind));
      }}
    />
  ) : (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-muted-foreground line-clamp-2 text-sm leading-5">
          {instructions.trim() === ""
            ? "No custom instructions"
            : instructions}
        </p>
        <Badge variant="outline">
          {`${moduleKinds.length} course module${
            moduleKinds.length === 1 ? "" : "s"
          }`}
        </Badge>
      </div>
      <Button
        onClick={() => {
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
