/**
 * One-time consent for the Kokoro narration model download (~40 MB).
 *
 * Narration is opt-in, but enabling it used to silently fetch the model on
 * every authenticated page load. The settings page now asks first: the
 * background voice service stays idle until consent is granted here, and
 * the flag persists so the learner is only ever asked once.
 */

const VOICE_DOWNLOAD_CONSENT_KEY = "curio-voice-download-consent";

const consentListeners = new Set<() => void>();

export function hasVoiceDownloadConsent(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return window.localStorage.getItem(VOICE_DOWNLOAD_CONSENT_KEY) === "granted";
}

/** Record the learner's yes to the download disclosure. */
export function grantVoiceDownloadConsent(): void {
  window.localStorage.setItem(VOICE_DOWNLOAD_CONSENT_KEY, "granted");
  for (const listener of consentListeners) {
    listener();
  }
}

/** Forget a previous yes (used when narration is turned off wholesale). */
export function revokeVoiceDownloadConsent(): void {
  window.localStorage.removeItem(VOICE_DOWNLOAD_CONSENT_KEY);
  for (const listener of consentListeners) {
    listener();
  }
}

export function subscribeToVoiceDownloadConsent(
  listener: () => void
): () => void {
  consentListeners.add(listener);
  return () => {
    consentListeners.delete(listener);
  };
}
