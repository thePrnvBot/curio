import type { UIMessage } from "ai";
import { Data } from "effect";

import { describeCause } from "./cause-description";

/** Long titles are cut once, never wrapped. */
export const CHAT_TITLE_MAX_LENGTH = 64;

const CHAT_TITLE_ELLIPSIS = "...";

/** Name for chats whose first user message carries no usable text. */
export const UNTITLED_CHAT_TITLE = "Untitled chat";

/**
 * Derives the chat title the transcript itself suggests: the first user
 * message's text, whitespace-normalized and truncated to one line. Chats
 * without usable first-user text get the untitled fallback, so the server
 * and the chat list render the same name for the same transcript.
 */
export function deriveFallbackChatTitle(
  messages: readonly Pick<UIMessage, "role" | "parts">[]
): string {
  const firstUserMessage = messages.find((message) => message.role === "user");
  const firstTextPart = firstUserMessage?.parts.find(
    (part) => part.type === "text"
  );
  if (firstTextPart?.type !== "text" || firstTextPart.text.trim() === "") {
    return UNTITLED_CHAT_TITLE;
  }
  const normalizedTitle = firstTextPart.text.trim().replaceAll(/\s+/gu, " ");
  if (normalizedTitle.length <= CHAT_TITLE_MAX_LENGTH) {
    return normalizedTitle;
  }
  return `${normalizedTitle.slice(
    0,
    CHAT_TITLE_MAX_LENGTH - CHAT_TITLE_ELLIPSIS.length
  )}${CHAT_TITLE_ELLIPSIS}`;
}

export interface ChatTitleCompositionRequest {
  /** Chat id — some gateways route model requests per conversation. */
  readonly chatId: string;
  /** The first user message text, capped by the caller. */
  readonly userText: string;
  /** The first assistant reply text, capped by the caller. */
  readonly assistantText: string;
}

export interface ChatTitleCompositionResult {
  readonly title: string;
}

export class TitleCompositionFailed extends Data.TaggedError(
  "TitleCompositionFailed"
)<{
  readonly chatId: string;
  readonly cause: unknown;
}> {
  override get message(): string {
    return `Failed to compose chat title — ${describeCause(this.cause)}`;
  }
}
