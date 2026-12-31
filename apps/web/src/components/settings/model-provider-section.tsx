import { Button } from "@curio/ui/components/button";
import { Skeleton } from "@curio/ui/components/skeleton";

import { canRemoveProviderKey } from "@/routes/_app/-settings-provider-key";

import {
  ActiveModelStatus,
  ProviderActions,
  ProviderFormFields,
  ProviderKeyStatus,
} from "./model-provider-fields";
import { SegmentedControl } from "./settings-primitives";
import { useModelProviderSettings } from "./use-model-provider-settings";

export function ModelProviderSection() {
  const {
    activeModel,
    cancelEditing,
    clearRequested,
    form,
    hasSavedKey,
    isBusy,
    isEditing,
    isError,
    isPending,
    isUsingSavedProvider,
    needsCustomKey,
    refetchSettings,
    removeSavedKey,
    resetToDefault,
    saveProvider,
    startEditing,
    updateForm,
  } = useModelProviderSettings();

  if (isPending) {
    return <Skeleton className="h-9 w-full max-w-72" />;
  }

  if (isError) {
    return (
      <div className="border-border flex flex-wrap items-center gap-3 rounded-lg border border-dashed px-4 py-3">
        <p className="text-muted-foreground text-xs">
          Could not load your saved provider settings.
        </p>
        <Button onClick={refetchSettings} size="sm" variant="outline">
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <ActiveModelStatus activeModel={activeModel} />
        {isEditing ? (
          <Button
            disabled={isBusy}
            onClick={cancelEditing}
            size="sm"
            variant="ghost"
          >
            Cancel
          </Button>
        ) : (
          <Button onClick={startEditing} size="sm" variant="outline">
            Edit model
          </Button>
        )}
      </div>

      {isEditing ? (
        <>
          <SegmentedControl
            ariaLabel="Provider"
            onSelect={(value) => {
              updateForm({
                ...form,
                provider: value === "openai-compatible" ? "openai-compatible" : "openai",
              });
            }}
            options={[
              { label: "OpenAI", value: "openai" },
              { label: "OpenAI-compatible", value: "openai-compatible" },
            ]}
            value={form.provider}
          />

          <ProviderFormFields form={form} setForm={updateForm} />

          <ProviderKeyStatus
            clearRequested={clearRequested}
            hasSavedKey={hasSavedKey}
            provider={form.provider}
            typedKey={form.apiKey}
          />

          <ProviderActions
            canRemoveKey={canRemoveProviderKey(form.provider)}
            hasSavedKey={hasSavedKey}
            isBusy={isBusy}
            isUsingSavedProvider={isUsingSavedProvider}
            onRemoveKey={removeSavedKey}
            onReset={resetToDefault}
            onSave={() => {
              saveProvider();
            }}
            saveDisabled={isBusy || form.model.trim() === "" || needsCustomKey}
          />
        </>
      ) : null}
    </div>
  );
}
