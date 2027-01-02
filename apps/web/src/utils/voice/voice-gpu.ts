import { z } from "zod";

import type { VoiceGpuPreference } from "./voice-cache";

/** GPU-valued preferences only; `wasm` is the explicit CPU option. */
export type VoiceGpuAdapterId = Exclude<VoiceGpuPreference, "wasm">;

export interface VoiceGpuAdapter {
  /** The power hint that produced this adapter; this is what we persist and
   * pass to `requestAdapter()` when the worker boots. */
  readonly id: VoiceGpuAdapterId;
  /** Friendly name reported by the browser, e.g. "NVIDIA GeForce RTX 4070". */
  readonly name: string;
}

export interface VoiceGpuDetection {
  /** Unique adapters, best first. Empty when WebGPU is unavailable. */
  readonly adapters: readonly VoiceGpuAdapter[];
  /** True when the browser (Firefox) blanks every adapter name. The options
   * then name the power hint instead, because no real name exists. */
  readonly namesHidden: boolean;
  readonly webgpuAvailable: boolean;
}

export interface GpuAdapterInfoLike {
  readonly architecture?: string | undefined;
  readonly description?: string | undefined;
  readonly device?: string | undefined;
  readonly isFallbackAdapter?: boolean | undefined;
  readonly vendor?: string | undefined;
}

const REQUEST_ORDER: readonly VoiceGpuAdapterId[] = [
  "high-performance",
  "low-power",
  "auto",
];

const VENDOR_NAMES = new Map<string, string>([
  ["amd", "AMD"],
  ["apple", "Apple"],
  ["arm", "ARM"],
  ["google", "Google"],
  ["imagination", "Imagination"],
  ["intel", "Intel"],
  ["microsoft", "Microsoft"],
  ["qualcomm", "Qualcomm"],
  ["nvidia", "NVIDIA"],
]);

const gpuAdapterInfoSchema = z.object({
  architecture: z.string().optional(),
  description: z.string().optional(),
  device: z.string().optional(),
  isFallbackAdapter: z.boolean().optional(),
  vendor: z.string().optional(),
});

function displayVendor(vendor: string | undefined) {
  if (vendor === undefined) {
    return "";
  }

  const trimmed = vendor.trim();

  return VENDOR_NAMES.get(trimmed.toLowerCase()) ?? trimmed;
}

/** `description` is the friendly name when the browser fills it in; otherwise
 * fall back to the vendor/architecture/device triple. */
export function formatGpuAdapterName(info?: GpuAdapterInfoLike) {
  if (info === undefined) {
    return null;
  }

  if (info.description !== undefined && info.description.trim() !== "") {
    return info.description.trim();
  }

  const parts = [
    displayVendor(info.vendor),
    info.architecture?.trim() ?? "",
    info.device?.trim() ?? "",
  ].filter((part) => part !== "");

  return parts.length === 0 ? null : parts.join(" · ");
}

async function requestAdapter(id: VoiceGpuAdapterId) {
  try {
    const options =
      id === "auto" ? undefined : ({ powerPreference: id } as const);

    return await navigator.gpu.requestAdapter(options);
  } catch {
    return null;
  }
}

const legacyAdapterFunctionSchema = z.custom<
  (this: GPUAdapter) => Promise<GpuAdapterInfoLike> | GpuAdapterInfoLike
>((value) => Object.prototype.toString.call(value) === "[object Function]");

async function readAdapterInfo(adapter: GPUAdapter) {
  const adapterWithInfo: GPUAdapter & {
    readonly info?: unknown;
    readonly requestAdapterInfo?: unknown;
  } = adapter;

  const parsedInfo = gpuAdapterInfoSchema.safeParse(adapterWithInfo.info);
  const existing = parsedInfo.success ? parsedInfo.data : undefined;

  if (existing !== undefined && formatGpuAdapterName(existing) !== null) {
    return existing;
  }

  const parsedLegacy = legacyAdapterFunctionSchema.safeParse(
    adapterWithInfo.requestAdapterInfo
  );

  if (!parsedLegacy.success) {
    return existing;
  }

  try {
    const legacyResult = await parsedLegacy.data.call(adapter);
    const parsedResult = gpuAdapterInfoSchema.safeParse(legacyResult);

    return parsedResult.success ? parsedResult.data : existing;
  } catch {
    return existing;
  }
}

function adapterLimitsSignature(adapter: GPUAdapter) {
  const {
    maxBufferSize,
    maxComputeInvocationsPerWorkgroup,
    maxComputeWorkgroupStorageSize,
    maxStorageBufferBindingSize,
  } = adapter.limits;

  return [
    maxBufferSize,
    maxComputeInvocationsPerWorkgroup,
    maxComputeWorkgroupStorageSize,
    maxStorageBufferBindingSize,
  ].join(":");
}

export function isWindowsPlatform() {
  if (typeof navigator === "undefined") {
    return false;
  }

  return /Windows|Win32|Win64/iu.test(navigator.userAgent);
}

export function hiddenGpuAdapterName(
  id: VoiceGpuAdapterId,
  index: number,
  total: number
) {
  if (total <= 1) {
    return "Browser's active GPU (name hidden)";
  }

  let hint = "default";

  if (id === "high-performance") {
    hint = "high-performance hint";
  } else if (id === "low-power") {
    hint = "low-power hint";
  }

  return `GPU ${index + 1} · ${hint} (name hidden)`;
}

export async function detectVoiceGpus() {
  if (typeof navigator === "undefined" || navigator.gpu === undefined) {
    return { adapters: [], namesHidden: false, webgpuAvailable: false };
  }

  interface Candidate {
    readonly id: VoiceGpuAdapterId;
    readonly name: string | null;
  }

  const candidates: Candidate[] = [];
  const seen = new Set<string>();

  for (const id of REQUEST_ORDER) {
    // oxlint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- adapter requests are serialized per driver
    const adapter = await requestAdapter(id);

    if (adapter === null) {
      continue;
    }

    // oxlint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- info may be an async legacy call
    const info = await readAdapterInfo(adapter);

    const adapterWithFallback: GPUAdapter & {
      readonly isFallbackAdapter?: boolean;
    } = adapter;

    const fallbackValue = adapterWithFallback.isFallbackAdapter;

    if (info?.isFallbackAdapter === true || fallbackValue === true) {
      continue;
    }

    const displayName = formatGpuAdapterName(info);

    const key =
      displayName === null
        ? `limits:${adapterLimitsSignature(adapter)}`
        : `name:${displayName.toLowerCase()}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    candidates.push({ id, name: displayName });
  }

  const namesHidden =
    candidates.length > 0 &&
    candidates.every((candidate) => candidate.name === null);

  const adapters = candidates.map((candidate, index) => ({
    id: candidate.id,
    name:
      candidate.name ??
      hiddenGpuAdapterName(candidate.id, index, candidates.length),
  }));

  return { adapters, namesHidden, webgpuAvailable: true };
}

/** The saved hint may not be in the fresh list (driver change, battery state).
 * Keep a readable option for it instead of rendering a blank select. */
export function voiceGpuFallbackLabel(id: VoiceGpuPreference) {
  if (id === "wasm") {
    return "CPU only (WASM)";
  }

  if (id === "auto") {
    return "Browser default GPU";
  }

  if (id === "high-performance") {
    return "High-performance GPU hint (not detected)";
  }

  return "Low-power GPU hint (not detected)";
}
