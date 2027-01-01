import { voiceGpuFallbackLabel } from "@/utils/voice/voice-gpu";
import type { VoiceGpuDetection } from "@/utils/voice/voice-gpu";
import type { VoiceGpuPreference } from "@/utils/voice/voice-manager";

export function NarrationGpuOptions({
  detectionFailed,
  enabled,
  gpuDetection,
  gpuPreference,
}: {
  detectionFailed: boolean;
  enabled: boolean;
  gpuDetection: VoiceGpuDetection | null;
  gpuPreference: VoiceGpuPreference;
}) {
  if (!enabled) {
    return (
      <option value={gpuPreference}>Enable narration to choose a GPU</option>
    );
  }

  if (!detectionFailed && gpuDetection === null) {
    return <option value={gpuPreference}>Looking for graphics cards…</option>;
  }

  const adapters = gpuDetection?.adapters ?? [];

  const currentGpuIsListed =
    gpuPreference === "wasm" ||
    adapters.some((adapter) => adapter.id === gpuPreference);

  return (
    <>
      {detectionFailed ? (
        <option disabled value="">
          GPU detection unavailable
        </option>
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
