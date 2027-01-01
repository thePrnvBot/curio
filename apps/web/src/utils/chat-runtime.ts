import { Chat } from "@ai-sdk/react";
import { isRunTailCapSignal } from "@curio/api/domain/chat-stream-signals";
import { DefaultChatTransport } from "ai";
import type { UIMessage } from "ai";

import { userFacingStreamError } from "./chat-error-state";

const instances = new Map<string, Chat<UIMessage>>();
const stoppedChatIds = new Set<string>();
const stoppedTurns = new Map<string, string | null>();
const resumeAttempts = new Map<string, number>();
const resumeTimers = new Map<string, number>();
let unsavedChatId: string | null = null;
const RESUME_DELAYS_MS = [1500, 4000, 8000] as const;

const TAIL_CAP_RESUME_DELAY_MS = 750;

const chatStreamErrors = new Map<string, string>();
const chatStreamErrorListeners = new Set<() => void>();
const chatStopListeners = new Set<(chatId: string, stopped: boolean) => void>();

function emitChatStreamErrorChange() {
  for (const listener of chatStreamErrorListeners) {
    listener();
  }
}

function emitChatStop(chatId: string, stopped: boolean) {
  for (const listener of chatStopListeners) {
    listener(chatId, stopped);
  }
}

export function subscribeToChatStop(
  listener: (chatId: string, stopped: boolean) => void
) {
  chatStopListeners.add(listener);

  return () => {
    chatStopListeners.delete(listener);
  };
}

export function subscribeToChatStreamError(listener: () => void) {
  chatStreamErrorListeners.add(listener);

  return () => {
    chatStreamErrorListeners.delete(listener);
  };
}

export function getChatStreamError(chatId: string) {
  return chatStreamErrors.get(chatId) ?? null;
}

function setChatStreamError(chatId: string, message: string) {
  if (chatStreamErrors.get(chatId) === message) {
    return;
  }

  chatStreamErrors.set(chatId, message);
  emitChatStreamErrorChange();
}

function clearChatStreamError(chatId: string) {
  if (!chatStreamErrors.delete(chatId)) {
    return;
  }

  emitChatStreamErrorChange();
}

function clearResumeTimer(chatId: string) {
  const timer = resumeTimers.get(chatId);

  if (timer === undefined) {
    return;
  }

  window.clearTimeout(timer);
  resumeTimers.delete(chatId);
}

/** Stopped-response state for a chat, retained so remounts and stops issued
 * from another surface (the command palette) keep showing the stopped state
 * until the next turn starts. */
export function getChatStoppedTurn(chatId: string) {
  if (!stoppedTurns.has(chatId)) {
    return null;
  }

  return { messageId: stoppedTurns.get(chatId) ?? null };
}

/** Marks a deliberate stop so the error path does not auto-reconnect it. */
export function markChatStopped(
  chatId: string,
  messageId: string | null = null
) {
  stoppedChatIds.add(chatId);
  stoppedTurns.set(chatId, messageId);
  clearResumeTimer(chatId);
  emitChatStop(chatId, true);
}

/** Clears the stop marker when a new user turn starts; a pending reconnect
 * belongs to the previous turn and must not race the fresh send. */
export function clearChatStopped(chatId: string) {
  stoppedChatIds.delete(chatId);
  stoppedTurns.delete(chatId);
  clearResumeTimer(chatId);
  emitChatStop(chatId, false);
}

class ReplayDefaultChatTransport extends DefaultChatTransport<UIMessage> {
  override readonly resumeStreamIsReplay = true;

  override async sendMessages(
    options: Parameters<DefaultChatTransport<UIMessage>["sendMessages"]>[0]
  ) {
    clearChatStreamError(options.chatId);

    return await super.sendMessages(options);
  }
}

function createTransport() {
  return new ReplayDefaultChatTransport({
    api: "/api/chat",
    credentials: "include",
    prepareSendMessagesRequest: ({ id, messages, messageId, trigger }) => ({
      body: {
        id,
        messageId,
        trigger,
        message: messages.at(-1),
      },
    }),
  });
}

const NEW_CHAT_EVENT = "curio:new-chat";

/** Starts a fresh conversation on the `/chat` route without a reload. */
export function requestNewChat() {
  window.dispatchEvent(new Event(NEW_CHAT_EVENT));
}

export function subscribeToNewChat(listener: () => void) {
  window.addEventListener(NEW_CHAT_EVENT, listener);

  return () => {
    window.removeEventListener(NEW_CHAT_EVENT, listener);
  };
}

const finishListeners = new Set<(chatId: string) => void>();

/** Fired when any instance's stream finishes (finish, abort or error) - even
 * while no chat component is subscribed to that instance. */
export function subscribeToChatFinish(listener: (chatId: string) => void) {
  finishListeners.add(listener);

  return () => {
    finishListeners.delete(listener);
  };
}

function emitFinish(chatId: string) {
  for (const listener of finishListeners) {
    listener(chatId);
  }
}

export interface ActiveChatActivity {
  readonly chatId: string;
  readonly streaming: boolean;
  readonly title: string;
}

const activity = new Map<string, ActiveChatActivity>();
const activityListeners = new Set<() => void>();

const EMPTY_STREAMING_SNAPSHOT: readonly ActiveChatActivity[] = [];
let streamingSnapshot: readonly ActiveChatActivity[] = EMPTY_STREAMING_SNAPSHOT;
let streamingSnapshotDirty = true;

function emitActivityChange() {
  streamingSnapshotDirty = true;

  for (const listener of activityListeners) {
    listener();
  }
}

export function subscribeToChatActivity(listener: () => void) {
  activityListeners.add(listener);

  return () => {
    activityListeners.delete(listener);
  };
}

/** Snapshot consumed through React's useSyncExternalStore. Rebuilt only when
 * the activity store changed since the previous call. */
export function getStreamingChatsSnapshot() {
  if (streamingSnapshotDirty) {
    streamingSnapshot = [...activity.values()].filter(
      (entry) => entry.streaming
    );
    streamingSnapshotDirty = false;
  }

  return streamingSnapshot;
}

export function markChatStreaming(chatId: string, title: string) {
  const streaming = true;
  const nextTitle = title === "" ? "Untitled chat" : title;
  const existing = activity.get(chatId);

  if (
    existing !== undefined &&
    existing.streaming === streaming &&
    existing.title === nextTitle
  ) {
    return;
  }

  activity.set(chatId, { chatId, streaming, title: nextTitle });
  emitActivityChange();
}

export function markChatIdle(chatId: string) {
  const existing = activity.get(chatId);

  if (existing === undefined) {
    return;
  }

  activity.delete(chatId);
  emitActivityChange();
}

/**
 * Drops every chat instance and marker. Component subscriptions are left
 * intact so their existing cleanup can run.
 */
export function resetChatRuntime() {
  const stoppedChatIdsToReset = [...stoppedTurns.keys()];

  for (const timer of resumeTimers.values()) {
    window.clearTimeout(timer);
  }

  resumeTimers.clear();
  instances.clear();
  stoppedChatIds.clear();
  stoppedTurns.clear();
  resumeAttempts.clear();
  activity.clear();
  chatStreamErrors.clear();
  unsavedChatId = null;
  emitActivityChange();
  emitChatStreamErrorChange();

  for (const stoppedChatId of stoppedChatIdsToReset) {
    emitChatStop(stoppedChatId, false);
  }
}

/**
 * Identity for the unsaved conversation at /chat. Stable across navigation
 * so the composer draft (and the cached Chat instance, in-flight stream
 * included) survive route remounts; only an explicit "New chat" rotates it.
 */
export function getUnsavedChatId(seed?: string) {
  unsavedChatId ??= seed ?? crypto.randomUUID();

  return unsavedChatId;
}

/** Rotates the unsaved chat identity: the deliberate "start over" action. */
export function rotateUnsavedChatId() {
  unsavedChatId = crypto.randomUUID();

  return unsavedChatId;
}

/**
 * Drops every runtime trace of a chat that was deleted on the server. If the
 * deleted chat was the cached unsaved conversation, rotate that identity so a
 * later /chat visit cannot resurrect it.
 */
export function forgetDeletedChat(chatId: string) {
  clearResumeTimer(chatId);
  stoppedChatIds.delete(chatId);
  const hadStoppedTurn = stoppedTurns.delete(chatId);
  resumeAttempts.delete(chatId);
  instances.delete(chatId);
  const hadError = chatStreamErrors.delete(chatId);
  const hadActivity = activity.delete(chatId);

  if (unsavedChatId === chatId) {
    unsavedChatId = crypto.randomUUID();
  }

  if (hadStoppedTurn) {
    emitChatStop(chatId, false);
  }

  if (hadActivity) {
    emitActivityChange();
  }

  if (hadError) {
    emitChatStreamErrorChange();
  }
}

/** Guarantees the next /chat mount is a fresh, empty conversation. */
export function startEmptyChat() {
  unsavedChatId = crypto.randomUUID();
}

/**
 * True when the given chat is the one currently on screen. On the `/chat`
 * route a brand-new conversation keeps its client-side unsaved id even after
 * the server persists it, so that route matches by unsaved id too.
 */
export function isViewingChat(chatId: string) {
  if (typeof window === "undefined") {
    return false;
  }

  const { pathname } = window.location;

  if (pathname === "/chat") {
    return getUnsavedChatId() === chatId;
  }

  return pathname === `/chat/${chatId}`;
}

const MAX_CACHED_CHAT_INSTANCES = 20;

export function getChatInstance(
  chatId: string,
  seedMessages?: readonly UIMessage[]
) {
  const existing = instances.get(chatId);

  if (existing !== undefined) {
    return existing;
  }

  if (instances.size >= MAX_CACHED_CHAT_INSTANCES) {
    const evictable = [...instances.keys()].find(
      (candidateChatId) => activity.get(candidateChatId)?.streaming !== true
    );

    if (evictable !== undefined) {
      instances.delete(evictable);
      clearResumeTimer(evictable);
      clearChatStreamError(evictable);
    }
  }

  const created = new Chat({
    id: chatId,
    messages: seedMessages ? [...seedMessages] : [],
    transport: createTransport(),
    onFinish: ({ isError }) => {
      clearResumeTimer(chatId);
      stoppedChatIds.delete(chatId);
      resumeAttempts.delete(chatId);

      if (!isError) {
        clearChatStreamError(chatId);
      }

      markChatIdle(chatId);
      emitFinish(chatId);
    },
    onError: (error) => {
      clearResumeTimer(chatId);
      const wasStopped = stoppedChatIds.delete(chatId);
      markChatIdle(chatId);
      emitFinish(chatId);

      if (wasStopped) {
        return;
      }

      const streamErrorMessage = userFacingStreamError(error);

      if (streamErrorMessage !== null) {
        setChatStreamError(chatId, streamErrorMessage);
      }

      const isTailCap =
        error instanceof Error && isRunTailCapSignal(error.message);

      if (isTailCap) {
        resumeAttempts.delete(chatId);
      } else {
        const attempt = (resumeAttempts.get(chatId) ?? 0) + 1;

        if (attempt > RESUME_DELAYS_MS.length) {
          return;
        }

        resumeAttempts.set(chatId, attempt);
      }

      const delayMs = isTailCap
        ? TAIL_CAP_RESUME_DELAY_MS
        : (RESUME_DELAYS_MS[(resumeAttempts.get(chatId) ?? 1) - 1] ?? 8000);

      const instance = instances.get(chatId);

      if (instance === undefined) {
        return;
      }

      const timer = window.setTimeout(() => {
        resumeTimers.delete(chatId);

        if (instances.get(chatId) !== instance || stoppedChatIds.has(chatId)) {
          return;
        }

        void (async () => {
          instance.clearError();

          try {
            await instance.resumeStream();
          } catch (resumeError: unknown) {
            console.warn("Chat resume failed", resumeError);
          }
        })();
      }, delayMs);

      resumeTimers.set(chatId, timer);
    },
  });

  instances.set(chatId, created);

  return created;
}
