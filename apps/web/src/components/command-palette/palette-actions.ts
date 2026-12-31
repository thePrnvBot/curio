import { toast } from "sonner";

import { getChatInstance, markChatStopped } from "@/utils/chat-runtime";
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
    }
  } catch {
    logger.warn("Could not settle detached chat run", chatId);
  }
}

export function stopStreamingChat(chatId: string) {
  markChatStopped(chatId);
  void getChatInstance(chatId).stop();
  void settleAbortedRun(chatId);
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
