import { toast } from "sonner";

import {
  getChatInstance,
  getChatStoppedTurn,
  markChatIdle,
  markChatStopped,
} from "@/utils/chat-runtime";
import { logger } from "@/utils/logger";
import { hasVoiceDownloadConsent } from "@/utils/voice-download-consent";
import {
  readVoicePreferences,
  saveVoicePreferences,
} from "@/utils/voice/voice-manager";

async function settleAbortedRun(chatId: string) {
  try {
    const response = await fetch(
      `/api/chat/${encodeURIComponent(chatId)}/abort`,
      {
        credentials: "include",
        method: "POST",
      }
    );

    if (!response.ok && response.status !== 404) {
      logger.error(
        "Detached chat abort endpoint failed",
        chatId,
        response.status
      );

      return false;
    }

    return true;
  } catch {
    logger.warn("Could not settle detached chat run", chatId);

    return false;
  }
}

async function settleAndNotify(chatId: string, onSettled?: () => void) {
  const settled = await settleAbortedRun(chatId);

  if (settled) {
    if (getChatStoppedTurn(chatId) !== null) {
      markChatIdle(chatId);
    }

    onSettled?.();
  }
}

export function stopStreamingChat(chatId: string, onSettled?: () => void) {
  markChatStopped(chatId);
  void getChatInstance(chatId).stop();
  void settleAndNotify(chatId, onSettled);
}

export function toggleNarration() {
  const preferences = readVoicePreferences();
  const enabled = !preferences.enabled;
  saveVoicePreferences({ ...preferences, enabled });

  if (!enabled) {
    toast.success("Narration off");

    return;
  }

  toast.success(
    hasVoiceDownloadConsent()
      ? "Narration on. Lessons will be spoken as they are generated."
      : "Narration on. Download the narration voice in Settings before lessons can speak."
  );
}
