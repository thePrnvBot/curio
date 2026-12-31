
const COMPOSER_DRAFT_PREFIX = "curio:composer:";

const MAX_DRAFT_LENGTH = 16_000;

/** Draft namespace for the unsaved conversation at /chat. */
export const NEW_CHAT_DRAFT_PREFIX = "new:";

export interface DraftStorage {
  /** Entry count; used to enumerate stale drafts for pruning. */
  readonly length: number;
  getItem: (key: string) => string | null;
  key: (index: number) => string | null;
  removeItem: (key: string) => void;
  setItem: (key: string, value: string) => void;
}

function browserStorage() {
  try {
    if (typeof window === "undefined") {
      return null;
    }

    return window.localStorage;
  } catch {
    return null;
  }
}

export function composerDraftKey(key: string) {
  return `${COMPOSER_DRAFT_PREFIX}${key}`;
}

/** Draft key for one unsaved conversation identity at /chat. */
export function newChatDraftKey(chatId: string) {
  return `${NEW_CHAT_DRAFT_PREFIX}${chatId}`;
}

export function readComposerDraft(
  key: string,
  storage: DraftStorage | null = browserStorage()
) {
  if (storage === null) {
    return "";
  }

  try {
    const value = storage.getItem(composerDraftKey(key));

    return value === null ? "" : value.slice(0, MAX_DRAFT_LENGTH);
  } catch {
    return "";
  }
}

export function writeComposerDraft(
  key: string,
  draft: string,
  storage: DraftStorage | null = browserStorage()
) {
  if (storage === null) {
    return;
  }

  try {
    if (draft.length === 0) {
      storage.removeItem(composerDraftKey(key));

      return;
    }

    storage.setItem(composerDraftKey(key), draft.slice(0, MAX_DRAFT_LENGTH));
  } catch (error: unknown) {
    console.warn("Failed to write composer draft", error);
  }
}

/**
 * Removes every stored unsaved-chat draft except the current one. Only one
 * unsaved conversation can be active at a time, so every other `new:` entry
 * belongs to a surface the learner abandoned by rotating or navigating away.
 */
export function pruneNewChatDrafts(
  keepChatId: string,
  storage: DraftStorage | null = browserStorage()
) {
  if (storage === null) {
    return;
  }

  try {
    const keepKey = composerDraftKey(newChatDraftKey(keepChatId));
    const namespacePrefix = `${COMPOSER_DRAFT_PREFIX}${NEW_CHAT_DRAFT_PREFIX}`;
    const staleKeys: string[] = [];

    for (let index = 0; index < storage.length; index += 1) {
      const storedKey = storage.key(index);

      if (
        storedKey !== null &&
        storedKey.startsWith(namespacePrefix) &&
        storedKey !== keepKey
      ) {
        staleKeys.push(storedKey);
      }
    }

    for (const staleKey of staleKeys) {
      storage.removeItem(staleKey);
    }
  } catch (error: unknown) {
    console.warn("Failed to prune stale chat drafts", error);
  }
}
