import { Button } from "@curio/ui/components/button";
import { Skeleton } from "@curio/ui/components/skeleton";

import { canRemoveProviderKey } from "@/routes/_app/-settings-provider-key";

import {
  ActiveModelStatus,
  ProviderActions,
  ProviderFormFields,
  ProviderKeyStatus,
} from "./model-provider-fields";
import type { ProviderFormErrors } from "./model-provider-fields";
import { SegmentedControl } from "./settings-primitives";
import { useModelProviderSettings } from "./use-model-provider-settings";
import type { ProviderFormState } from "./use-model-provider-settings";

const MODEL_ID_MAX_LENGTH = 200;
const BASE_URL_MAX_LENGTH = 2000;
const API_KEY_MIN_LENGTH = 20;
const API_KEY_MAX_LENGTH = 300;

function isValidBaseUrl(value: string) {
  try {
    const url = new URL(value);

    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function validateProviderForm(form: ProviderFormState) {
  const errors: ProviderFormErrors = {};

  const trimmedBaseUrl = form.baseUrl.trim();

  if (form.provider === "openai-compatible") {
    if (trimmedBaseUrl === "") {
      errors.baseUrl = "Enter a base URL for the custom service.";
    } else if (trimmedBaseUrl.length > BASE_URL_MAX_LENGTH) {
      errors.baseUrl = "Base URL must be 2,000 characters or fewer.";
    } else if (!isValidBaseUrl(trimmedBaseUrl)) {
      errors.baseUrl =
        "Enter a valid http(s) URL, e.g. https://api.example.com/v1.";
    }
  }

  const trimmedModel = form.model.trim();

  if (trimmedModel === "") {
    errors.model = "Enter a model ID.";
  } else if (trimmedModel.length > MODEL_ID_MAX_LENGTH) {
    errors.model = "Model ID must be 200 characters or fewer.";
  }

  const trimmedApiKey = form.apiKey.trim();

  if (
    trimmedApiKey !== "" &&
    (trimmedApiKey.length < API_KEY_MIN_LENGTH ||
      trimmedApiKey.length > API_KEY_MAX_LENGTH)
  ) {
    errors.apiKey = "API key must be 20 to 300 characters.";
  }

  return errors;
}

export function ModelProviderSection() {
  const {
    activeModel,
    cancelEditing,
    clearRequested,
    errorMessage,
    form,
    hasCompatibleSavedKey,
    hasSavedKey,
    isBusy,
    isClearing,
    isEditing,
    isError,
    isPending,
    isRefetching,
    isRuntimePending,
    isRuntimeRefetching,
    isSaving,
    isUsingSavedProvider,
    needsCustomKey,
    refetchRuntimeSettings,
    refetchSettings,
    removeSavedKey,
    resetToDefault,
    runtimeError,
    saveProvider,
    startEditing,
    updateForm,
  } = useModelProviderSettings();

  if (isPending) {
    return <Skeleton className="h-9 w-full max-w-72" />;
  }

  if (isError) {
    return (
      <div
        className="border-destructive/30 bg-destructive/5 flex min-w-0 flex-wrap items-center gap-3 rounded-xl border px-4 py-3"
        role="alert"
      >
        <p className="text-destructive min-w-0 text-xs break-words">
          Could not load your saved provider settings.
        </p>
        <Button
          aria-busy={isRefetching}
          disabled={isRefetching}
          onClick={refetchSettings}
          size="sm"
          variant="outline"
        >
          {isRefetching ? "Retrying…" : "Retry"}
        </Button>
      </div>
    );
  }

  const errors = validateProviderForm(form);

  const hasValidationErrors =
    errors.apiKey !== undefined ||
    errors.baseUrl !== undefined ||
    errors.model !== undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <ActiveModelStatus
          activeModel={activeModel}
          isLoading={!isUsingSavedProvider && isRuntimePending}
        />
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

      {runtimeError && !isUsingSavedProvider ? (
        <div className="flex flex-wrap items-center gap-3" role="alert">
          <p className="text-destructive min-w-0 text-xs break-words">
            Could not load the server’s default model. Save a model provider to
            choose one explicitly.
          </p>
          <Button
            aria-busy={isRuntimeRefetching}
            disabled={isRuntimeRefetching}
            onClick={refetchRuntimeSettings}
            size="sm"
            variant="outline"
          >
            {isRuntimeRefetching ? "Retrying…" : "Retry"}
          </Button>
        </div>
      ) : null}

      {isEditing ? (
        <>
          <SegmentedControl
            ariaLabel="Provider"
            onSelect={(value) => {
              updateForm({
                ...form,
                provider:
                  value === "openai-compatible"
                    ? "openai-compatible"
                    : "openai",
              });
            }}
            options={[
              { label: "OpenAI", value: "openai" },
              { label: "OpenAI-compatible", value: "openai-compatible" },
            ]}
            value={form.provider}
          />

          <ProviderFormFields
            errors={errors}
            form={form}
            setForm={updateForm}
          />

          <ProviderKeyStatus
            clearRequested={clearRequested}
            hasCompatibleSavedKey={hasCompatibleSavedKey}
            needsCustomKey={needsCustomKey}
            provider={form.provider}
            typedKey={form.apiKey}
          />

          <ProviderActions
            canRemoveKey={canRemoveProviderKey(form.provider)}
            clearRequested={clearRequested}
            hasSavedKey={hasSavedKey}
            isBusy={isBusy}
            isClearing={isClearing}
            isSaving={isSaving}
            isUsingSavedProvider={isUsingSavedProvider}
            onRemoveKey={removeSavedKey}
            onReset={resetToDefault}
            onSave={() => {
              saveProvider();
            }}
            saveDisabled={isBusy || needsCustomKey || hasValidationErrors}
          />
          {errorMessage === null ? null : (
            <p className="text-destructive text-xs break-words" role="alert">
              {`Could not save model settings: ${errorMessage}`}
            </p>
          )}
        </>
      ) : null}
    </div>
  );
}
