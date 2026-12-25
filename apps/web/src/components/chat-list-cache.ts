export interface ChatListIdentity {
  readonly id: string;
}

/** Restores one failed optimistic deletion without overwriting newer cache
 * updates. The original position is best-effort and clamped to the live list. */
export function restoreChatToList<T extends ChatListIdentity>(
  chats: T[] | undefined,
  previousChat: T | undefined,
  previousChatIndex: number
): T[] | undefined {
  if (
    chats === undefined ||
    previousChat === undefined ||
    chats.some((chat) => chat.id === previousChat.id)
  ) {
    return chats;
  }

  const restored = [...chats];
  const restoredIndex = Math.min(
    Math.max(previousChatIndex, 0),
    restored.length
  );
  restored.splice(restoredIndex, 0, previousChat);
  return restored;
}
