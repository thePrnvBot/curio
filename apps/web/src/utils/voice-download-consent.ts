
const VOICE_DOWNLOAD_CONSENT_KEY = "curio-voice-download-consent";

const consentListeners = new Set<() => void>();

export function hasVoiceDownloadConsent() {
  if (typeof window === "undefined") {
    return false;
  }

  return window.localStorage.getItem(VOICE_DOWNLOAD_CONSENT_KEY) === "granted";
}

/** Record the learner's yes to the download disclosure. */
export function grantVoiceDownloadConsent() {
  window.localStorage.setItem(VOICE_DOWNLOAD_CONSENT_KEY, "granted");

  for (const listener of consentListeners) {
    listener();
  }
}

/** Forget a previous yes (used when narration is turned off wholesale). */
export function revokeVoiceDownloadConsent() {
  window.localStorage.removeItem(VOICE_DOWNLOAD_CONSENT_KEY);

  for (const listener of consentListeners) {
    listener();
  }
}

export function subscribeToVoiceDownloadConsent(listener: () => void) {
  consentListeners.add(listener);

  return () => {
    consentListeners.delete(listener);
  };
}
