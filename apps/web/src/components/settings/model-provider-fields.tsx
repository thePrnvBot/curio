import { Badge } from "@curio/ui/components/badge";
import { Button } from "@curio/ui/components/button";
import { Input } from "@curio/ui/components/input";

import { SettingsInfoIcon } from "@/components/settings-help-title";
import type { ProviderChoice } from "@/routes/_app/-settings-provider-key";

import type { ProviderFormState } from "./use-model-provider-settings";

function ProviderField(props: {
  label: string;
  onChange: (value: string) => void;
  placeholder: string;
  type?: "password" | "text" | "url";
  value: string;
}) {
  return (
    <label className="block">
      <span className="section-label mb-1 block leading-4 sm:min-h-8">
        {props.label}
      </span>
      <Input
        onChange={(inputEvent) => {
          props.onChange(inputEvent.target.value);
        }}
        placeholder={props.placeholder}
        type={props.type ?? "text"}
        value={props.value}
      />
    </label>
  );
}

export function ActiveModelStatus({ activeModel }: { activeModel: string }) {
  const formattedModel = activeModel
    .replaceAll("-", " ")
    .replaceAll(/\b[a-z]/gu, (letter) => letter.toUpperCase());

  return (
    <div>
      <p className="section-label">Active model</p>
      <p className="mt-1 break-words text-sm leading-5 font-medium">
        {formattedModel}
      </p>
    </div>
  );
}

export function ProviderFormFields({
  form,
  setForm,
}: {
  form: ProviderFormState;
  setForm: (next: ProviderFormState) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {form.provider === "openai-compatible" ? (
        <ProviderField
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
  hasSavedKey,
  provider,
  typedKey,
}: {
  clearRequested: boolean;
  hasSavedKey: boolean;
  provider: ProviderChoice;
  typedKey: string;
}) {
  if (provider === "openai-compatible" && hasSavedKey) {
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

  if (clearRequested) {
    return (
      <Badge variant="outline">Key will be removed on save</Badge>
    );
  }

  if (hasSavedKey && typedKey.trim() === "") {
    return (
      <Badge variant="outline">Using saved key</Badge>
    );
  }

  return null;
}

export function ProviderActions({
  canRemoveKey,
  hasSavedKey,
  isBusy,
  isUsingSavedProvider,
  onRemoveKey,
  onReset,
  onSave,
  saveDisabled,
}: {
  canRemoveKey: boolean;
  hasSavedKey: boolean;
  isBusy: boolean;
  isUsingSavedProvider: boolean;
  onRemoveKey: () => void;
  onReset: () => void;
  onSave: () => void;
  saveDisabled: boolean;
}) {
  return (
    <div className="flex items-center justify-end gap-2">
      {hasSavedKey && canRemoveKey ? (
        <Button
          disabled={saveDisabled}
          onClick={onRemoveKey}
          size="sm"
          variant="ghost"
        >
          Remove saved key
        </Button>
      ) : null}
      {isUsingSavedProvider ? (
        <Button disabled={isBusy} onClick={onReset} size="sm" variant="outline">
          Use default
        </Button>
      ) : null}
      <Button disabled={saveDisabled} onClick={onSave} size="sm">
        Save provider
      </Button>
    </div>
  );
}
