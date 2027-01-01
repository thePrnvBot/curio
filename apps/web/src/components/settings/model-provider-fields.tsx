import { Badge } from "@curio/ui/components/badge";
import { Button } from "@curio/ui/components/button";
import { Input } from "@curio/ui/components/input";
import { Skeleton } from "@curio/ui/components/skeleton";

import { SettingsInfoIcon } from "@/components/settings-help-title";
import type { ProviderChoice } from "@/routes/_app/-settings-provider-key";

import type { ProviderFormState } from "./use-model-provider-settings";

export interface ProviderFormErrors {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

function ProviderField(props: {
  error: string | undefined;
  id: string;
  label: string;
  onChange: (value: string) => void;
  placeholder: string;
  type?: "password" | "text" | "url";
  value: string;
}) {
  const errorId = `${props.id}-error`;

  return (
    <label className="block min-w-0">
      <span className="text-foreground mb-1 block text-sm leading-5 font-medium break-words sm:min-h-8">
        {props.label}
      </span>
      <Input
        aria-describedby={props.error === undefined ? undefined : errorId}
        aria-invalid={props.error === undefined ? undefined : true}
        id={props.id}
        onChange={(inputEvent) => {
          props.onChange(inputEvent.target.value);
        }}
        placeholder={props.placeholder}
        type={props.type ?? "text"}
        value={props.value}
      />
      {props.error === undefined ? null : (
        <p className="text-destructive mt-1 text-xs break-words" id={errorId}>
          {props.error}
        </p>
      )}
    </label>
  );
}

export function ActiveModelStatus({
  activeModel,
  isLoading = false,
}: {
  activeModel: string;
  isLoading?: boolean;
}) {
  const formattedModel = activeModel
    .replaceAll("-", " ")
    .replaceAll(/\b[a-z]/gu, (letter) => letter.toUpperCase());

  return (
    <div className="min-w-0 flex-1">
      <p className="section-label">Active model</p>
      {isLoading ? (
        <Skeleton className="mt-1 h-6 w-40 max-w-full" />
      ) : (
        <p className="mt-1 text-base leading-6 font-medium break-words">
          {formattedModel}
        </p>
      )}
    </div>
  );
}

export function ProviderFormFields({
  errors,
  form,
  setForm,
}: {
  errors: ProviderFormErrors;
  form: ProviderFormState;
  setForm: (next: ProviderFormState) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {form.provider === "openai-compatible" ? (
        <ProviderField
          error={errors.baseUrl}
          id="provider-base-url"
          label="Base URL"
          onChange={(value) => {
            setForm({ ...form, baseUrl: value });
          }}
          placeholder="https://api.example.com/v1"
          type="url"
          value={form.baseUrl}
        />
      ) : null}
      <ProviderField
        error={errors.model}
        id="provider-model"
        label="Model ID"
        onChange={(value) => {
          setForm({ ...form, model: value });
        }}
        placeholder={
          form.provider === "openai" ? "gpt-4o-mini" : "glm-4.6, kimi-k2, ..."
        }
        value={form.model}
      />
      <ProviderField
        error={errors.apiKey}
        id="provider-api-key"
        label={
          form.provider === "openai"
            ? "API key (optional — uses the server key)"
            : "API key (required for custom services)"
        }
        onChange={(value) => {
          setForm({ ...form, apiKey: value });
        }}
        placeholder="sk-..."
        type="password"
        value={form.apiKey}
      />
      {form.provider === "openai-compatible" ? (
        <div className="flex justify-end sm:col-span-2">
          <SettingsInfoIcon
            description="Custom services need your own API key. The server key is never sent to a host you choose."
            label="Custom API key privacy"
          />
        </div>
      ) : null}
    </div>
  );
}

export function ProviderKeyStatus({
  clearRequested,
  hasCompatibleSavedKey,
  needsCustomKey,
  provider,
  typedKey,
}: {
  clearRequested: boolean;
  hasCompatibleSavedKey: boolean;
  needsCustomKey: boolean;
  provider: ProviderChoice;
  typedKey: string;
}) {
  if (clearRequested) {
    return <Badge variant="outline">Key will be removed on save</Badge>;
  }

  if (needsCustomKey) {
    return (
      <Badge variant="outline">API key required for custom services</Badge>
    );
  }

  if (provider === "openai-compatible" && hasCompatibleSavedKey) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {typedKey.trim() === "" ? (
          <Badge variant="outline">Using saved key</Badge>
        ) : null}
        <SettingsInfoIcon
          description="Custom services need an API key. Choose “Use default” to remove this provider and its saved key."
          label="Saved custom API key"
        />
      </div>
    );
  }

  if (hasCompatibleSavedKey && typedKey.trim() === "") {
    return <Badge variant="outline">Using saved key</Badge>;
  }

  return null;
}

export function ProviderActions({
  canRemoveKey,
  clearRequested,
  hasSavedKey,
  isBusy,
  isClearing,
  isSaving,
  isUsingSavedProvider,
  onRemoveKey,
  onReset,
  onSave,
  saveDisabled,
}: {
  canRemoveKey: boolean;
  clearRequested: boolean;
  hasSavedKey: boolean;
  isBusy: boolean;
  isClearing: boolean;
  isSaving: boolean;
  isUsingSavedProvider: boolean;
  onRemoveKey: () => void;
  onReset: () => void;
  onSave: () => void;
  saveDisabled: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {hasSavedKey && canRemoveKey ? (
        <Button
          aria-busy={isSaving && clearRequested}
          disabled={saveDisabled}
          onClick={onRemoveKey}
          size="sm"
          variant="ghost"
        >
          {isSaving && clearRequested ? "Removing…" : "Remove saved key"}
        </Button>
      ) : null}
      {isUsingSavedProvider ? (
        <Button
          aria-busy={isClearing}
          disabled={isBusy}
          onClick={onReset}
          size="sm"
          variant="outline"
        >
          {isClearing ? "Resetting…" : "Use default"}
        </Button>
      ) : null}
      <Button
        aria-busy={isSaving && !clearRequested}
        disabled={saveDisabled}
        onClick={onSave}
        size="sm"
      >
        {isSaving && !clearRequested ? "Saving…" : "Save provider"}
      </Button>
    </div>
  );
}
