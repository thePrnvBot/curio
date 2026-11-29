import { afterEach, describe, expect, it, vi } from "vitest";

import {
  grantVoiceDownloadConsent,
  hasVoiceDownloadConsent,
  revokeVoiceDownloadConsent,
  subscribeToVoiceDownloadConsent,
} from "./voice-download-consent";

describe("voice download consent", () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("is not granted by default", () => {
    expect(hasVoiceDownloadConsent()).toBe(false);
  });

  it("is granted after the disclosure is accepted", () => {
    grantVoiceDownloadConsent();
    expect(hasVoiceDownloadConsent()).toBe(true);
  });

  it("ignores unrelated stored values", () => {
    window.localStorage.setItem("curio-voice-download-consent", "maybe");
    expect(hasVoiceDownloadConsent()).toBe(false);
  });

  it("is revoked after revokeVoiceDownloadConsent", () => {
    grantVoiceDownloadConsent();
    revokeVoiceDownloadConsent();
    expect(hasVoiceDownloadConsent()).toBe(false);
  });

  it("notifies subscribers when consent changes", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToVoiceDownloadConsent(listener);

    grantVoiceDownloadConsent();
    expect(listener).toHaveBeenCalledTimes(1);

    revokeVoiceDownloadConsent();
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    grantVoiceDownloadConsent();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
