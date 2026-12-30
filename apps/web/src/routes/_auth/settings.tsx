import {
  COURSE_LESSON_KINDS,
  COURSE_LESSON_KIND_DETAILS,
} from "@curio/api/domain/course";
import type { CourseLessonKind } from "@curio/api/domain/course";
import {
  DEFAULT_MODULE_KINDS,
  MAX_CUSTOM_INSTRUCTIONS_LENGTH,
  sameModuleKinds,
  withModuleKindToggled,
} from "@curio/api/domain/learning-preferences";
import { Badge } from "@curio/ui/components/badge";
import { Button } from "@curio/ui/components/button";
import { Input } from "@curio/ui/components/input";
import { Skeleton } from "@curio/ui/components/skeleton";
import { Textarea } from "@curio/ui/components/textarea";
import { cn } from "@curio/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  BookOpenIcon,
  BotIcon,
  ChevronDownIcon,
  InfoIcon,
  MonitorIcon,
  MoonStarIcon,
  SunIcon,
  UserIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useReducer, useState } from "react";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { toast } from "sonner";

import { SettingsAccountSection } from "@/components/account/settings-account-section";
import { PageContainer, PageHeader } from "@/components/page-layout";
import { AppPageSkeleton } from "@/components/page-skeletons";
import {
  SettingsHelpTitle,
  SettingsInfoIcon,
  SettingsTooltip,
} from "@/components/settings-help-title";
import { getRuntimeSettings } from "@/functions/get-runtime-settings";
import { logger } from "@/utils/logger";
import { createRouteHead } from "@/utils/route-head";
import {
  disableInteractionSounds,
  enableInteractionSounds,
  playInteractionCue,
  soundSettingEnabled,
} from "@/utils/sound";
import { useTRPC } from "@/utils/trpc";
import {
  grantVoiceDownloadConsent,
  hasVoiceDownloadConsent,
} from "@/utils/voice-download-consent";
import {
  detectVoiceGpus,
  voiceGpuFallbackLabel,
} from "@/utils/voice/voice-gpu";
import type { VoiceGpuDetection } from "@/utils/voice/voice-gpu";
import {
  getVoiceCatalog,
  getVoiceCatalogSnapshot,
  getVoiceModelDownloadState,
  readVoicePreferences,
  saveVoicePreferences,
  subscribeToVoiceModelDownload,
  subscribeToVoicePreferences,
  subscribeToVoiceStatus,
  warmVoiceWorker,
} from "@/utils/voice/voice-manager";
import type {
  VoiceGpuPreference,
  VoiceManagerStatus,
  VoiceModelDownloadState,
  VoicePreferences,
} from "@/utils/voice/voice-manager";
import type { VoiceCatalogEntry } from "@/utils/voice/voice-worker-protocol";

import {
  canRemoveProviderKey,
  customProviderNeedsKey,
  providerKeyUpdateToInput,
  resolveProviderKeyUpdate,
} from "./-settings-provider-key";
import type { ProviderChoice } from "./-settings-provider-key";
import { soundToggleReducer } from "./-settings-sound-state";

export const Route = createFileRoute("/_auth/settings")({
  component: SettingsRoute,
  // Warm the independently loaded sections in parallel so navigating to
  // Settings shows the page skeleton once instead of two staggered section
  // skeletons; failures stay handled by each section's retry UI.
  loader: async ({ context }) => {
    await Promise.allSettled([
      context.queryClient.ensureQueryData(
        context.trpc.modelSettings.get.queryOptions()
      ),
      context.queryClient.ensureQueryData(
        context.trpc.learningPreferences.get.queryOptions()
      ),
    ]);
  },
  pendingComponent: () => <AppPageSkeleton />,
  head: createRouteHead({
    description:
      "Your profile, appearance, narration, and the model that powers the Director.",
    title: "Settings",
  }),
});

const THEME_OPTIONS: {
  icon: ReactElement;
  label: string;
  theme: "dark" | "light" | "system";
}[] = [
  {
    icon: <SunIcon className="size-4" aria-hidden="true" />,
    label: "Light",
    theme: "light",
  },
  {
    icon: <MoonStarIcon className="size-4" aria-hidden="true" />,
    label: "Dark",
    theme: "dark",
  },
  {
    icon: <MonitorIcon className="size-4" aria-hidden="true" />,
    label: "System",
    theme: "system",
  },
];

interface ProviderFormState {
  apiKey: string;
  baseUrl: string;
  model: string;
  provider: ProviderChoice;
}

/* ------------------------------- row layout ------------------------------- */

/** One setting per row, with hover help and a single control group. */
function SettingsRow({
  children,
  description,
  title,
}: {
  children: ReactNode;
  description: string;
  title: string;
}): ReactElement {
  return (
    <div className="grid gap-y-3 px-4 py-4 sm:px-5 sm:py-5 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] md:items-start md:gap-x-8">
      <div className="md:pt-1">
        <SettingsHelpTitle description={description} title={title} />
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A dashboard-style card with a clear section heading and divided rows. */
function SettingsGroup({
  children,
  id,
  label,
}: {
  children: ReactNode;
  id: string;
  label: string;
}): ReactElement {
  return (
    <section
      aria-labelledby={`settings-${id}-title`}
      className="surface-card scroll-mt-20 overflow-hidden"
      id={id}
    >
      <header className="bg-muted/25 border-border/80 border-b px-5 py-4">
        <h2
          className="text-foreground text-sm font-semibold"
          id={`settings-${id}-title`}
        >
          {label}
        </h2>
      </header>
      <div className="divide-border divide-y">{children}</div>
    </section>
  );
}

const SETTINGS_SECTIONS = [
  {
    href: "#account",
    icon: <UserIcon aria-hidden="true" className="size-4 shrink-0" />,
    label: "Account",
  },
  {
    href: "#appearance",
    icon: <MonitorIcon aria-hidden="true" className="size-4 shrink-0" />,
    label: "Appearance",
  },
  {
    href: "#learning",
    icon: <BookOpenIcon aria-hidden="true" className="size-4 shrink-0" />,
    label: "Learning",
  },
  {
    href: "#model",
    icon: <BotIcon aria-hidden="true" className="size-4 shrink-0" />,
    label: "Model",
  },
] as const;

/* ----------------------------- shared controls ---------------------------- */

interface SegmentedOption {
  readonly icon?: ReactElement;
  readonly label: string;
  readonly value: string;
}

/** Flat segmented control: a single hairline border with divider separators.
 * The active segment is tinted; nothing is raised or boxed. */
function SegmentedControl({
  ariaLabel,
  onSelect,
  options,
  value,
}: {
  ariaLabel: string;
  onSelect: (value: string) => void;
  options: readonly SegmentedOption[];
  value: string;
}): ReactElement {
  return (
    <fieldset
      aria-label={ariaLabel}
      className="border-border bg-background inline-flex h-11 max-w-full items-stretch divide-x overflow-x-auto rounded-lg border sm:h-8"
    >
      {options.map((option) => {
        const isActive = value === option.value;
        return (
          <button
            aria-pressed={isActive}
            className={`focus-visible:ring-ring flex min-w-0 items-center justify-center gap-1.5 px-3 text-xs font-medium whitespace-nowrap transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset ${
              isActive
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            }`}
            key={option.value}
            onClick={() => {
              onSelect(option.value);
            }}
            type="button"
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </fieldset>
  );
}

/** Minimal switch with a full 44px activation area around the visual track. */
function SettingSwitch({
  ariaLabel,
  checked,
  disabled,
  onToggle,
}: {
  ariaLabel: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}): ReactElement {
  return (
    <button
      aria-checked={checked}
      aria-label={ariaLabel}
      className={cn(
        "focus-visible:ring-ring/40 inline-flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2",
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
      )}
      disabled={disabled}
      onClick={onToggle}
      role="switch"
      type="button"
    >
      <span
        aria-hidden="true"
        className={cn(
          "relative h-5 w-9 rounded-full transition-colors",
          checked ? "bg-brand" : "bg-input"
        )}
      >
        <span
          className={cn(
            "bg-background absolute top-0.5 left-0.5 size-4 rounded-full shadow-xs transition-transform",
            checked ? "translate-x-4" : "translate-x-0"
          )}
        />
      </span>
    </button>
  );
}

const selectClass =
  "border-input bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/25 dark:bg-white/[0.03] h-8 rounded-md border px-2.5 text-[13px] transition-[border-color,box-shadow] duration-150 outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50";

/** Native select with Curio chrome: the OS arrow is replaced by a lucide
 * chevron so selects match the inputs instead of the platform. */
function SettingsSelect({
  children,
  className,
  ...props
}: ComponentProps<"select">): ReactElement {
  return (
    <span className={cn("relative inline-flex", className)}>
      <select
        className={`${selectClass} w-full appearance-none pr-8`}
        {...props}
      >
        {children}
      </select>
      <ChevronDownIcon
        aria-hidden="true"
        className="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2"
      />
    </span>
  );
}

function ProviderField(props: {
  label: string;
  onChange: (value: string) => void;
  placeholder: string;
  type?: "password" | "text" | "url";
  value: string;
}): ReactElement {
  return (
    <label className="block">
      <span className="section-label mb-1 block leading-4 sm:min-h-8">
        {props.label}
      </span>
      <Input
        onChange={(inputEvent) => props.onChange(inputEvent.target.value)}
        placeholder={props.placeholder}
        type={props.type ?? "text"}
        value={props.value}
      />
    </label>
  );
}

/* --------------------------- model provider row --------------------------- */

function gpuStatusMessage(detection: VoiceGpuDetection | null): string | null {
  if (detection === null) {
    return "Looking for graphics cards…";
  }
  if (!detection.webgpuAvailable) {
    return "This browser can't use a graphics card for narration, so Curio will use the CPU instead. Lessons still play, but audio may take longer to start.";
  }
  if (detection.namesHidden) {
    return null;
  }
  if (detection.adapters.length === 0) {
    return "No graphics card was found for narration, so Curio will use the CPU. Lessons still play, but audio may take longer to start.";
  }
  return "These are the graphics cards this browser can use for narration. On Windows, Chrome uses a single card for the whole browser; to prefer your faster card, set Chrome to High performance under Windows Settings → System → Display → Graphics.";
}

function NarrationGpuOptions({
  detectionFailed,
  enabled,
  gpuDetection,
  gpuPreference,
}: {
  detectionFailed: boolean;
  enabled: boolean;
  gpuDetection: VoiceGpuDetection | null;
  gpuPreference: VoiceGpuPreference;
}): ReactElement {
  if (!enabled) {
    return (
      <option value={gpuPreference}>Enable narration to choose a GPU</option>
    );
  }

  const adapters = gpuDetection?.adapters ?? [];
  const currentGpuIsListed =
    gpuPreference === "wasm" ||
    adapters.some((adapter) => adapter.id === gpuPreference);
  return (
    <>
      {detectionFailed ? (
        <option value="">GPU detection unavailable</option>
      ) : null}
      {!detectionFailed && gpuDetection === null ? (
        <option value="">Looking for graphics cards…</option>
      ) : null}
      {adapters.map((adapter) => (
        <option key={adapter.id} value={adapter.id}>
          {adapter.name}
        </option>
      ))}
      {currentGpuIsListed ? null : (
        <option value={gpuPreference}>
          {voiceGpuFallbackLabel(gpuPreference)}
        </option>
      )}
      <option value="wasm">CPU only (slower)</option>
    </>
  );
}

/**
 * One-time Kokoro model download disclosure: nothing is fetched until the
 * learner accepts it here. After consent, the row reports download progress
 * (the background service warms the worker the moment consent lands).
 */
function acceptVoiceDownload(): void {
  playInteractionCue("toggle", { emphasis: "subtle" });
  grantVoiceDownloadConsent();
  warmVoiceWorker();
}

function NarrationModelDownloadDisclosure({
  consented,
  failure,
  onAccept,
  state,
}: {
  consented: boolean;
  failure: string | null;
  onAccept: () => void;
  state: VoiceModelDownloadState;
}): ReactElement | null {
  if (!consented) {
    return (
      <div className="border-border/80 mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <SettingsInfoIcon
          description="Narration needs the Kokoro voice model — a one-time download of roughly 80 MB on the CPU engine, up to 330 MB when a graphics card is available. Nothing is downloaded until you agree."
          label="Narration download"
        />
        <Button onClick={onAccept} size="sm" variant="outline">
          Download voice
        </Button>
      </div>
    );
  }
  if (failure !== null) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-3" role="alert">
        <p className="text-destructive text-xs">
          Couldn’t download the narration voice. Check your connection and try
          again.
        </p>
        <Button onClick={onAccept} size="sm" variant="outline">
          Retry download
        </Button>
      </div>
    );
  }

  if (state.kind === "loading") {
    return (
      <output className="mt-3 block space-y-2">
        <p className="text-muted-foreground text-xs">
          {state.percent === 0
            ? "Preparing the narration voice…"
            : "Downloading the narration voice…"}
        </p>
        <progress
          aria-label="Narration voice download progress"
          className="accent-brand block h-1 w-full max-w-xs"
          max={100}
          value={state.percent}
        />
      </output>
    );
  }
  return (
    <output className="text-muted-foreground mt-3 block text-xs">
      {state.kind === "ready"
        ? "Narration voice is downloaded and ready."
        : "Preparing the narration voice…"}
    </output>
  );
}

function compareVoiceGrades(first: string, second: string): number {
  if (first === "") {
    return 1;
  }
  if (second === "") {
    return -1;
  }
  return first.localeCompare(second);
}

function ActiveModelStatus({
  activeModel,
}: {
  activeModel: string;
}): ReactElement {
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

function ProviderFormFields({
  form,
  setForm,
}: {
  form: ProviderFormState;
  setForm: (next: ProviderFormState) => void;
}): ReactElement {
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
            ? "API key (optional — uses Curio's shared key)"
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
            description="Custom services need your own API key. Curio’s shared key is never sent to a host you choose."
            label="Custom API key privacy"
          />
        </div>
      ) : null}
    </div>
  );
}

function ProviderKeyStatus({
  clearRequested,
  hasSavedKey,
  provider,
  typedKey,
}: {
  clearRequested: boolean;
  hasSavedKey: boolean;
  provider: ProviderChoice;
  typedKey: string;
}): ReactElement | null {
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

function ProviderActions({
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
}): ReactElement {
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

function ModelProviderSection(): ReactElement {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(trpc.modelSettings.get.queryOptions());
  const runtimeQuery = useQuery({
    queryFn: () => getRuntimeSettings(),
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

  function updateForm(next: ProviderFormState): void {
    if (next.apiKey !== form.apiKey || next.provider !== form.provider) {
      setClearRequested(false);
    }
    setForm(next);
  }

  const providerSettings = settingsQuery.data;
  // Initialize the form from the server settings once; deriving this from
  // the query data during render would reset user edits on every render.
  // The update is scheduled in a rAF so React Compiler does not see it as a
  // synchronous setState inside the effect.
  useEffect(() => {
    if (formInitialized || providerSettings === undefined) {
      return;
    }
    const data = providerSettings;
    const frame = requestAnimationFrame(() => {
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
    return () => cancelAnimationFrame(frame);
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
  } = {}): void {
    const keyUpdate = resolveProviderKeyUpdate({
      clearRequested: clearKey || clearRequested,
      hasSavedKey,
      typedKey: form.apiKey,
    });
    setSettingsMutation.mutate(
      {
        apiKey: providerKeyUpdateToInput(keyUpdate),
        baseUrl: form.baseUrl.trim() === "" ? null : form.baseUrl.trim(),
        model: form.model.trim(),
        provider: form.provider,
      },
      {
        onError: (mutationError) => {
          toast.error(mutationError.message);
        },
        onSuccess: (saved) => {
          setClearRequested(false);
          setIsEditing(false);
          setForm((current) => ({ ...current, apiKey: "" }));
          queryClient.setQueryData(trpc.modelSettings.get.queryKey(), saved);
          playInteractionCue("success");
          toast.success("Model provider saved");
        },
      }
    );
  }

  function removeSavedKey(): void {
    setClearRequested(true);
    saveProvider({ clearKey: true });
  }

  function resetToDefault(): void {
    clearSettingsMutation.mutate(undefined, {
      onError: (mutationError) => {
        toast.error(mutationError.message);
      },
      onSuccess: () => {
        setClearRequested(false);
        setIsEditing(false);
        setForm({ apiKey: "", baseUrl: "", model: "", provider: "openai" });
        void queryClient.invalidateQueries({
          queryKey: trpc.modelSettings.get.queryKey(),
        });
        playInteractionCue("close", { emphasis: "subtle" });
        toast.success("Using the server default provider again");
      },
    });
  }

  if (settingsQuery.isPending) {
    return <Skeleton className="h-9 w-full max-w-72" />;
  }

  if (settingsQuery.isError) {
    return (
      <div className="border-border flex flex-wrap items-center gap-3 rounded-lg border border-dashed px-4 py-3">
        <p className="text-muted-foreground text-xs">
          Could not load your saved provider settings.
        </p>
        <Button
          onClick={() => {
            void settingsQuery.refetch();
          }}
          size="sm"
          variant="outline"
        >
          Retry
        </Button>
      </div>
    );
  }

  const { data: savedSettings } = settingsQuery;
  const isUsingSavedProvider =
    savedSettings !== null && savedSettings !== undefined;
  // A custom endpoint needs a key saved for that same provider; the server
  // rejects anything else. Blank still means "keep" when that key exists.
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

  function cancelEditing(): void {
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
          <Button
            onClick={() => {
              setIsEditing(true);
            }}
            size="sm"
            variant="outline"
          >
            Edit model
          </Button>
        )}
      </div>

      {isEditing ? (
        <>
          <SegmentedControl
            ariaLabel="Provider"
            onSelect={(value) => {
              updateForm({ ...form, provider: value as ProviderChoice });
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

/* --------------------------- learning preferences -------------------------- */

function LearningPreferencesSection(): ReactElement {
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

  // Initialize once from the server value; deriving the textarea from query
  // data during render would overwrite edits on every refetch.
  useEffect(() => {
    if (initialized || preferencesQuery.data === undefined) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      setInitialized(true);
      setInstructions(preferencesQuery.data?.customInstructions ?? "");
      setModuleKinds(
        preferencesQuery.data?.moduleKinds ?? DEFAULT_MODULE_KINDS
      );
    });
    return () => cancelAnimationFrame(frame);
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

  function savePreferences(): void {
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

  function cancelEditing(): void {
    setInstructions(preferencesQuery.data?.customInstructions ?? "");
    setModuleKinds(
      preferencesQuery.data?.moduleKinds ?? DEFAULT_MODULE_KINDS
    );
    setIsEditing(false);
  }

  return isEditing ? (
    <div className="space-y-4">
      <div className="space-y-2.5">
        <Textarea
          aria-label="Learning preferences for the Director"
          className="min-h-28"
          maxLength={MAX_CUSTOM_INSTRUCTIONS_LENGTH}
          onChange={(changeEvent) => {
            setInstructions(changeEvent.target.value);
          }}
          placeholder="e.g. Explain with analogies and concrete examples. Keep lessons under 10 minutes. Quiz me every few lessons. Avoid jargon until I ask for it."
          rows={5}
          value={instructions}
        />
        <p className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
          <span className="font-mono tabular-nums">
            {`${instructions.length}/${MAX_CUSTOM_INSTRUCTIONS_LENGTH}`}
          </span>
          <SettingsInfoIcon
            description="These preferences are used in every Director chat."
            label="Learning preference scope"
          />
        </p>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-foreground flex items-center gap-1 text-[13px] font-medium">
          <span>Course modules</span>
          <SettingsInfoIcon
            description="Choose which lesson types the Director can include in a course. Keep at least one enabled."
            label="Course modules"
          />
        </legend>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {COURSE_LESSON_KINDS.map((kind) => {
            const detail = COURSE_LESSON_KIND_DETAILS[kind];
            const isEnabled = moduleKinds.includes(kind);
            const isLastEnabled = isEnabled && moduleKinds.length === 1;
            return (
              <SettingsTooltip
                description={
                  isLastEnabled
                    ? `${detail.summary} Keep at least one course module enabled.`
                    : detail.summary
                }
                key={kind}
              >
                <button
                  aria-label={detail.label}
                  aria-pressed={isEnabled}
                  className={cn(
                    "focus-visible:ring-ring/40 flex min-h-11 w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-2",
                    isEnabled
                      ? "border-border bg-muted/40"
                      : "border-border/70 hover:bg-muted/20 border-dashed",
                    isLastEnabled
                      ? "cursor-not-allowed opacity-60"
                      : "cursor-pointer"
                  )}
                  aria-disabled={isLastEnabled}
                  onClick={() => {
                    if (isLastEnabled) {
                      return;
                    }
                    setModuleKinds((current) =>
                      withModuleKindToggled(current, kind)
                    );
                  }}
                  type="button"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-2 shrink-0 rounded-full",
                      isEnabled ? "bg-brand" : "bg-muted-foreground/40"
                    )}
                  />
                  <span className="min-w-0 flex-1 text-[13px] leading-tight font-medium">
                    {detail.label}
                  </span>
                  <InfoIcon
                    aria-hidden="true"
                    className="text-muted-foreground/60 size-3.5 shrink-0"
                  />
                </button>
              </SettingsTooltip>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          disabled={setMutation.isPending}
          onClick={cancelEditing}
          size="sm"
          variant="ghost"
        >
          Cancel
        </Button>
        <Button
          disabled={!isDirty || isTooLong || setMutation.isPending}
          onClick={savePreferences}
          size="sm"
        >
          Save preferences
        </Button>
      </div>
    </div>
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

/* ------------------------------ page - rows ------------------------------- */

function SettingsRoute(): ReactElement {
  const { session } = Route.useRouteContext();
  const { theme, setTheme } = useTheme();
  const [activeSection, setActiveSection] = useState("account");
  const [soundState, dispatchSound] = useReducer(soundToggleReducer, {
    kind: "uninitialized",
  });
  const [narrationPreferences, setNarrationPreferences] =
    useState<VoicePreferences>(readVoicePreferences);
  const [voiceCatalog, setVoiceCatalog] = useState<
    readonly VoiceCatalogEntry[]
  >(() => getVoiceCatalogSnapshot() ?? []);
  const [voiceCatalogState, setVoiceCatalogState] = useState<
    "loading" | "ready" | "error"
  >(() => (getVoiceCatalogSnapshot() === null ? "loading" : "ready"));
  const [voiceCatalogAttempt, setVoiceCatalogAttempt] = useState(0);
  const [gpuDetection, setGpuDetection] = useState<VoiceGpuDetection | null>(
    null
  );
  const [gpuDetectionFailed, setGpuDetectionFailed] = useState(false);
  const [voiceDownloadState, setVoiceDownloadState] =
    useState<VoiceModelDownloadState>(getVoiceModelDownloadState);
  const [voiceStatus, setVoiceStatus] = useState<VoiceManagerStatus>({
    kind: "idle",
  });

  // Hydration guard + initial sound preference read; these are client-only
  // values so they must be set after mount. The initial reads are scheduled
  // in a rAF so React Compiler does not see them as synchronous setState.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      dispatchSound({ type: "hydrate", enabled: soundSettingEnabled() });
    });
    const unsubscribe = subscribeToVoicePreferences(() => {
      setNarrationPreferences(readVoicePreferences());
    });
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, []);

  // Static catalogs are already ready on first paint; async providers still
  // resolve after mount and keep the select disabled until then.
  useEffect(() => {
    if (voiceCatalogAttempt === 0 && getVoiceCatalogSnapshot() !== null) {
      return;
    }
    let cancelled = false;
    async function loadVoiceCatalog(): Promise<void> {
      try {
        const catalog = await getVoiceCatalog();
        if (!cancelled) {
          setVoiceCatalog(catalog);
          setVoiceCatalogState("ready");
        }
      } catch (error: unknown) {
        logger.warn("Failed to load narration voice catalog", error);
        if (!cancelled) {
          setVoiceCatalogState("error");
        }
      }
    }
    void loadVoiceCatalog();
    return () => {
      cancelled = true;
    };
  }, [voiceCatalogAttempt]);

  // Adapter discovery only powers option labels; the preference is a WebGPU
  // power hint, not an adapter index (the web API has no such thing). It is
  // only worth probing (and only worth showing) when narration is on: an
  // adapter list for a switched-off feature is noise, and the probe cost
  // every settings visit for nothing.
  useEffect(() => {
    if (!narrationPreferences.enabled) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const detection = await detectVoiceGpus();
        if (!cancelled) {
          setGpuDetection(detection);
          setGpuDetectionFailed(false);
        }
      } catch (error: unknown) {
        logger.warn("Failed to detect narration GPUs", error);
        if (!cancelled) {
          setGpuDetectionFailed(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [narrationPreferences.enabled]);

  // The narration model downloads only after the learner accepts the
  // disclosure in this row; the background service warms the worker the
  // moment consent lands. Progress comes straight from the worker.
  const narrationModelConsented = hasVoiceDownloadConsent();
  useEffect(() => {
    const unsubscribeDownload = subscribeToVoiceModelDownload(
      setVoiceDownloadState
    );
    const unsubscribeStatus = subscribeToVoiceStatus(setVoiceStatus);
    return () => {
      unsubscribeDownload();
      unsubscribeStatus();
    };
  }, []);

  async function toggleSound(): Promise<void> {
    if (soundState.kind === "enabled") {
      disableInteractionSounds();
      dispatchSound({ type: "request-disable" });
      playInteractionCue("toggle", { emphasis: "subtle" });
      return;
    }
    dispatchSound({ type: "request-enable" });
    try {
      // Trust the browser's answer over the toggle state: without a
      // successful unlock nothing will sound.
      const unlocked = await enableInteractionSounds();
      if (unlocked) {
        dispatchSound({ type: "enable-succeeded" });
        playInteractionCue("toggle");
      } else {
        dispatchSound({ type: "enable-failed" });
        toast.error("Audio is unavailable in this browser");
      }
    } catch {
      // enableInteractionSounds already surfaces failures via its own
      // error handling; the toggle just needs to reset its busy state.
      dispatchSound({ type: "enable-failed" });
    }
  }

  const isNarrationEnabled = narrationPreferences.enabled;
  let gpuStatus: string | null = null;
  if (isNarrationEnabled) {
    gpuStatus = gpuDetectionFailed
      ? "Could not inspect graphics cards. The browser's default will be used."
      : gpuStatusMessage(gpuDetection);
  }

  return (
    <div className="-mt-14 min-h-0 flex-1 overflow-y-auto overscroll-none">
      <PageContainer className="pt-20" width="default">
        <PageHeader title="Settings" />

        <div className="grid items-start gap-5 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8">
          <nav
            aria-label="Settings sections"
            className="bg-card border-border/80 flex gap-1 overflow-x-auto rounded-lg border p-1.5 lg:sticky lg:top-16 lg:flex-col"
          >
            {SETTINGS_SECTIONS.map((section) => (
              <a
                aria-current={
                  activeSection === section.href.slice(1) ? "location" : undefined
                }
                className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring flex min-h-10 shrink-0 items-center gap-2 rounded-md px-3 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none aria-[current=location]:bg-muted aria-[current=location]:text-foreground"
                href={section.href}
                key={section.href}
                onClick={() => {
                  setActiveSection(section.href.slice(1));
                }}
              >
                {section.icon}
                {section.label}
              </a>
            ))}
          </nav>

          <div className="min-w-0 space-y-5 lg:space-y-6">
            <SettingsGroup id="account" label="Account">
              {session === null ? null : (
                <SettingsAccountSection session={session} />
              )}
            </SettingsGroup>

            <SettingsGroup id="appearance" label="Appearance">
              <SettingsRow
                description="Follow your device's theme, or keep Curio light or dark."
                title="Appearance"
              >
                {soundState.kind === "uninitialized" ? (
                  <Skeleton className="h-8 w-60" />
                ) : (
                  <SegmentedControl
                    ariaLabel="Theme"
                    onSelect={(value) => {
                      playInteractionCue("select", { emphasis: "subtle" });
                      setTheme(value as "dark" | "light" | "system");
                    }}
                    options={THEME_OPTIONS.map((themeOption) => ({
                      icon: themeOption.icon,
                      label: themeOption.label,
                      value: themeOption.theme,
                    }))}
                    // The control reflects the stored preference (the persisted
                    // choice), not the resolved appearance - otherwise picking
                    // System while the OS is dark would highlight two chips.
                    value={theme ?? "system"}
                  />
                )}
              </SettingsRow>

              <SettingsRow
                description="Soft sounds as you click, select, and save. Browsers only allow audio after a click, so turning this on is all that's needed."
                title="Interaction sounds"
              >
                {soundState.kind === "uninitialized" ? (
                  <Skeleton className="my-3 h-5 w-9 rounded-full" />
                ) : (
                  <SettingSwitch
                    ariaLabel="Interaction sounds"
                    checked={soundState.kind === "enabled"}
                    disabled={soundState.kind === "enabling"}
                    onToggle={() => {
                      void toggleSound();
                    }}
                  />
                )}
              </SettingsRow>
            </SettingsGroup>

            <SettingsGroup id="learning" label="Learning">
              <SettingsRow
                description="Tell the Director how you learn best. These notes shape every lesson: pace, depth, tone, examples, and study strategies."
                title="Learning preferences"
              >
                <LearningPreferencesSection />
              </SettingsRow>

              <SettingsRow
                description="Have guided lessons read aloud in the voice and at the speed you choose."
                title="Lesson narration"
              >
                {soundState.kind === "uninitialized" ? (
                  <Skeleton className="h-8 w-full" />
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <SettingSwitch
                      ariaLabel="Lesson narration"
                      checked={isNarrationEnabled}
                      onToggle={() => {
                        playInteractionCue("toggle", { emphasis: "subtle" });
                        saveVoicePreferences({
                          ...narrationPreferences,
                          enabled: !narrationPreferences.enabled,
                        });
                      }}
                    />
                    <SettingsSelect
                      aria-label="Narration voice"
                      className="w-60 max-w-full"
                      disabled={
                        !isNarrationEnabled || voiceCatalogState !== "ready"
                      }
                      onChange={(changeEvent) => {
                        playInteractionCue("select", { emphasis: "subtle" });
                        saveVoicePreferences({
                          ...narrationPreferences,
                          voiceId: changeEvent.target.value,
                        });
                      }}
                      value={narrationPreferences.voiceId}
                    >
                      {voiceCatalogState === "loading" && (
                        <option value="">Loading voices…</option>
                      )}
                      {voiceCatalogState === "error" && (
                        <option value="">Voice catalog unavailable</option>
                      )}
                      {(
                        [
                          "en-us",
                          "en-gb",
                          "ja",
                          "zh",
                          "es",
                          "fr-fr",
                          "hi",
                          "it",
                          "pt-br",
                        ] as const
                      ).map((languageCode) => {
                        const languageVoices = voiceCatalog.filter(
                          (entry) => entry.languageCode === languageCode
                        );
                        if (languageVoices.length === 0) {
                          return null;
                        }
                        return (
                          <optgroup label={languageCode} key={languageCode}>
                            {languageVoices
                              .toSorted((first, second) =>
                                compareVoiceGrades(first.grade, second.grade)
                              )
                              .map((entry) => (
                                <option
                                  key={entry.voiceId}
                                  value={entry.voiceId}
                                >
                                  {entry.displayName}
                                  {entry.grade === ""
                                    ? ""
                                    : ` · ${entry.grade}`}
                                </option>
                              ))}
                          </optgroup>
                        );
                      })}
                    </SettingsSelect>
                    <SettingsSelect
                      aria-label="Narration speed"
                      className="w-20"
                      disabled={!isNarrationEnabled}
                      onChange={(changeEvent) => {
                        playInteractionCue("select", { emphasis: "subtle" });
                        saveVoicePreferences({
                          ...narrationPreferences,
                          speed: Number(changeEvent.target.value),
                        });
                      }}
                      value={narrationPreferences.speed}
                    >
                      {[0.8, 1, 1.1, 1.25, 1.5].map((speed) => (
                        <option key={speed} value={speed}>
                          {`${speed}x`}
                        </option>
                      ))}
                    </SettingsSelect>
                  </div>
                )}
                {voiceCatalogState === "error" ? (
                  <div
                    className="mt-3 flex flex-wrap items-center gap-3"
                    role="alert"
                  >
                    <p className="text-destructive text-xs">
                      Couldn’t load the narration voices.
                    </p>
                    <Button
                      onClick={() => {
                        setVoiceCatalogState("loading");
                        setVoiceCatalogAttempt((attempt) => attempt + 1);
                      }}
                      size="sm"
                      variant="outline"
                    >
                      Retry voices
                    </Button>
                  </div>
                ) : null}
                {soundState.kind !== "uninitialized" &&
                isNarrationEnabled ? (
                  <NarrationModelDownloadDisclosure
                    consented={narrationModelConsented}
                    failure={
                      voiceDownloadState.kind !== "ready" &&
                      voiceStatus.kind === "voice-failed"
                        ? voiceStatus.message
                        : null
                    }
                    onAccept={acceptVoiceDownload}
                    state={voiceDownloadState}
                  />
                ) : null}
              </SettingsRow>

              <SettingsRow
                description="Choose the graphics card (GPU) that creates narration audio. A faster card gets lessons speaking sooner; the CPU option works everywhere but is slower. Changes apply right away, and audio you've already generated is kept."
                title="Narration GPU"
              >
                <div className="space-y-2">
                  <SettingsSelect
                    aria-label="Narration GPU"
                    className="w-full max-w-72"
                    disabled={!isNarrationEnabled || gpuDetection === null}
                    onChange={(changeEvent) => {
                      playInteractionCue("select", { emphasis: "subtle" });
                      saveVoicePreferences({
                        ...narrationPreferences,
                        gpuPreference: changeEvent.target
                          .value as VoiceGpuPreference,
                      });
                    }}
                    value={narrationPreferences.gpuPreference}
                  >
                    <NarrationGpuOptions
                      detectionFailed={gpuDetectionFailed}
                      enabled={isNarrationEnabled}
                      gpuDetection={gpuDetection}
                      gpuPreference={narrationPreferences.gpuPreference}
                    />
                  </SettingsSelect>
                  {gpuStatus === null ? null : (
                    <div className="flex justify-end">
                      <SettingsInfoIcon
                        description={gpuStatus}
                        label="Graphics processor status"
                      />
                    </div>
                  )}
                </div>
              </SettingsRow>
            </SettingsGroup>

            <SettingsGroup id="model" label="Model">
              <SettingsRow
                description="The AI model that powers the Director. Use OpenAI, or connect any service that supports the same API."
                title="Model provider"
              >
                <ModelProviderSection />
              </SettingsRow>
            </SettingsGroup>
          </div>
        </div>
      </PageContainer>
    </div>
  );
}
