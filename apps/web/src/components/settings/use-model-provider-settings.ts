import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { getRuntimeSettings } from "@/functions/get-runtime-settings";
import {
  customProviderNeedsKey,
  providerKeyUpdateToInput,
  resolveProviderKeyUpdate,
} from "@/routes/_app/-settings-provider-key";
import type { ProviderChoice } from "@/routes/_app/-settings-provider-key";
import { playInteractionCue } from "@/utils/sound";
import { useTRPC } from "@/utils/trpc";

export interface ProviderFormState {
  apiKey: string;
  baseUrl: string;
  model: string;
  provider: ProviderChoice;
}

export function useModelProviderSettings() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(trpc.modelSettings.get.queryOptions());

  const runtimeQuery = useQuery({
    queryFn: async () => await getRuntimeSettings(),
    queryKey: ["runtime-settings"],
  });

  const [form, setForm] = useState<ProviderFormState>({
    apiKey: "",
    baseUrl: "",
    model: "",
    provider: "openai",
  });

  const [formInitialized, setFormInitialized] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [clearRequested, setClearRequested] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);

  function updateForm(next: ProviderFormState) {
    if (next.apiKey !== form.apiKey || next.provider !== form.provider) {
      setClearRequested(false);
    }

    setMutationError(null);
    setForm(next);
  }

  const providerSettings = settingsQuery.data;
  useEffect(() => {
    let frame: number | undefined;

    if (!formInitialized && providerSettings !== undefined) {
      const data = providerSettings;

      frame = requestAnimationFrame(() => {
        setFormInitialized(true);

        if (data === null) {
          return;
        }

        const { baseUrl, model, provider } = data;
        setForm({
          apiKey: "",
          baseUrl: baseUrl ?? "",
          model,
          provider,
        });
      });
    }

    return () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  }, [formInitialized, providerSettings]);

  const setSettingsMutation = useMutation(
    trpc.modelSettings.set.mutationOptions()
  );

  const clearSettingsMutation = useMutation(
    trpc.modelSettings.clear.mutationOptions()
  );

  const isBusy =
    setSettingsMutation.isPending || clearSettingsMutation.isPending;

  const hasSavedKey = settingsQuery.data?.hasApiKey ?? false;

  function saveProvider({
    clearKey = false,
  }: {
    clearKey?: boolean;
  } = {}) {
    const keyUpdate = resolveProviderKeyUpdate({
      clearRequested: clearKey || clearRequested,
      hasSavedKey,
      typedKey: form.apiKey,
    });

    setMutationError(null);
    setSettingsMutation.mutate(
      {
        apiKey: providerKeyUpdateToInput(keyUpdate),
        baseUrl:
          form.provider === "openai" || form.baseUrl.trim() === ""
            ? null
            : form.baseUrl.trim(),
        model: form.model.trim(),
        provider: form.provider,
      },
      {
        onError: (error) => {
          setMutationError(error.message);
          toast.error(error.message);
        },
        onSuccess: (saved) => {
          setMutationError(null);
          setClearRequested(false);
          setIsEditing(false);
          setForm({
            apiKey: "",
            baseUrl: saved.baseUrl ?? "",
            model: saved.model,
            provider: saved.provider,
          });
          queryClient.setQueryData(trpc.modelSettings.get.queryKey(), saved);
          playInteractionCue("success");
          toast.success("Model provider saved");
        },
      }
    );
  }

  function removeSavedKey() {
    setClearRequested(true);
    saveProvider({ clearKey: true });
  }

  function resetToDefault() {
    setMutationError(null);
    clearSettingsMutation.mutate(undefined, {
      onError: (error) => {
        setMutationError(error.message);
        toast.error(error.message);
      },
      onSuccess: () => {
        setMutationError(null);
        setClearRequested(false);
        setIsEditing(false);
        setForm({ apiKey: "", baseUrl: "", model: "", provider: "openai" });
        queryClient.setQueryData(trpc.modelSettings.get.queryKey(), null);
        void queryClient.invalidateQueries({
          queryKey: trpc.modelSettings.get.queryKey(),
        });
        playInteractionCue("close", { emphasis: "subtle" });
        toast.success("Using the server default provider again");
      },
    });
  }

  const { data: savedSettings } = settingsQuery;

  const isUsingSavedProvider =
    savedSettings !== null && savedSettings !== undefined;

  const hasCompatibleSavedKey =
    hasSavedKey &&
    (form.provider === "openai" || savedSettings?.provider === form.provider);

  const needsCustomKey = customProviderNeedsKey({
    hasApiKey: hasSavedKey,
    provider: form.provider,
    savedSettings,
    typedKey: form.apiKey,
  });

  const runtimeSettings = runtimeQuery.isError ? undefined : runtimeQuery.data;

  const activeModel = isUsingSavedProvider
    ? savedSettings.model
    : (runtimeSettings?.model ?? "—");

  function startEditing() {
    setMutationError(null);
    setClearRequested(false);
    setForm(
      savedSettings === null || savedSettings === undefined
        ? { apiKey: "", baseUrl: "", model: "", provider: "openai" }
        : {
            apiKey: "",
            baseUrl: savedSettings.baseUrl ?? "",
            model: savedSettings.model,
            provider: savedSettings.provider,
          }
    );
    setIsEditing(true);
  }

  function refetchSettings() {
    void settingsQuery.refetch();
  }

  function refetchRuntimeSettings() {
    void runtimeQuery.refetch();
  }

  function cancelEditing() {
    setMutationError(null);
    setClearRequested(false);
    setForm(
      savedSettings === null || savedSettings === undefined
        ? { apiKey: "", baseUrl: "", model: "", provider: "openai" }
        : {
            apiKey: "",
            baseUrl: savedSettings.baseUrl ?? "",
            model: savedSettings.model,
            provider: savedSettings.provider,
          }
    );
    setIsEditing(false);
  }

  return {
    activeModel,
    cancelEditing,
    clearRequested,
    form,
    errorMessage: mutationError,
    hasCompatibleSavedKey,
    hasSavedKey,
    isBusy,
    isClearing: clearSettingsMutation.isPending,
    isEditing,
    isError: settingsQuery.isError,
    isPending: settingsQuery.isPending,
    isRefetching: settingsQuery.isFetching && !settingsQuery.isPending,
    isRuntimePending: runtimeQuery.isPending,
    isRuntimeRefetching: runtimeQuery.isFetching && !runtimeQuery.isPending,
    isSaving: setSettingsMutation.isPending,
    isUsingSavedProvider,
    needsCustomKey,
    refetchRuntimeSettings,
    refetchSettings,
    removeSavedKey,
    resetToDefault,
    runtimeError: runtimeQuery.isError,
    saveProvider,
    startEditing,
    updateForm,
  };
}
