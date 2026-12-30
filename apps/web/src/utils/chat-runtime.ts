import { Chat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import type { UIMessage, UIMessageChunk } from "ai";

import { userFacingStreamError } from "./chat-error-state";
import { isRunTailCapSignal } from "./chat-stream-signals";

/**
 * Chat instances live OUTSIDE the React tree so streams keep running when
 * the user navigates to another conversation - remounting with the same
 * chat id reattaches to the identical instance, in-flight stream included.
 */

const instances = new Map<string, Chat<UIMessage>>();
const stoppedChatIds = new Set<string>();
const resumeAttempts = new Map<string, number>();
const resumeTimers = new Map<string, number>();
let unsavedChatId: string | null = null;
const RESUME_DELAYS_MS = [1500, 4000, 8000] as const;
/** A capped replay tail reconnects quickly: nothing failed, the connection
 * simply reached its open-request bound while the run stayed alive. */
const TAIL_CAP_RESUME_DELAY_MS = 750;

/**
 * Last user-facing stream failure per chat. The SDK's auto-resume cycle
 * clears its own `error` state while reconnecting — and a reconnect that finds
 * no active run finishes with status `ready` — so the failure lives here
 * until a fresh turn starts or a resumed stream completes successfully.
 */
const chatStreamErrors = new Map<string, string>();
const chatStreamErrorListeners = new Set<() => void>();

function emitChatStreamErrorChange(): void {
  for (const listener of chatStreamErrorListeners) {
    listener();
  }
}

export function subscribeToChatStreamError(listener: () => void): () => void {
  chatStreamErrorListeners.add(listener);
  return () => {
    chatStreamErrorListeners.delete(listener);
  };
}

export function getChatStreamError(chatId: string): string | null {
  return chatStreamErrors.get(chatId) ?? null;
}

function setChatStreamError(chatId: string, message: string): void {
  if (chatStreamErrors.get(chatId) === message) {
    return;
  }
  chatStreamErrors.set(chatId, message);
  emitChatStreamErrorChange();
}

function clearChatStreamError(chatId: string): void {
  if (!chatStreamErrors.delete(chatId)) {
    return;
  }
  emitChatStreamErrorChange();
}

/** Cancels any scheduled reconnect for a conversation. */
function clearResumeTimer(chatId: string): void {
  const timer = resumeTimers.get(chatId);
  if (timer === undefined) {
    return;
  }
  window.clearTimeout(timer);
  resumeTimers.delete(chatId);
}

/** Marks a deliberate stop so the error path does not auto-reconnect it. */
export function markChatStopped(chatId: string): void {
  stoppedChatIds.add(chatId);
  clearResumeTimer(chatId);
}

/** Clears the stop marker when a new user turn starts; a pending reconnect
 * belongs to the previous turn and must not race the fresh send. */
export function clearChatStopped(chatId: string): void {
  stoppedChatIds.delete(chatId);
  clearResumeTimer(chatId);
}

/**
 * A durable chat replays the whole active run from storage on reconnect
 * (GET /api/chat/{id}/stream). Telling the AI SDK that reconnection is a
 * full replay makes it reset the streaming message state first, so replayed
 * chunks rebuild the response instead of duplicating partial text.
 */
class ReplayDefaultChatTransport extends DefaultChatTransport<UIMessage> {
  override readonly resumeStreamIsReplay = true;

  override sendMessages(
    options: Parameters<DefaultChatTransport<UIMessage>["sendMessages"]>[0]
  ): Promise<ReadableStream<UIMessageChunk>> {
    // Every fresh turn (send, regenerate, retry) supersedes the previous
    // failure; the chat's persisted error banner clears with the new attempt.
    clearChatStreamError(options.chatId);
    return super.sendMessages(options);
  }
}

function createTransport(): DefaultChatTransport<UIMessage> {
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

/* ------------------------------- new chat signal ----------------------------- */

const NEW_CHAT_EVENT = "curio:new-chat";

/** Starts a fresh conversation on the `/chat` route without a reload. */
export function requestNewChat(): void {
  window.dispatchEvent(new Event(NEW_CHAT_EVENT));
}

export function subscribeToNewChat(listener: () => void): () => void {
  window.addEventListener(NEW_CHAT_EVENT, listener);
  return () => {
    window.removeEventListener(NEW_CHAT_EVENT, listener);
  };
}

/* ------------------------------- finish events ------------------------------- */

const finishListeners = new Set<(chatId: string) => void>();

/** Fired when any instance's stream finishes (finish, abort or error) - even
 * while no chat component is subscribed to that instance. */
export function subscribeToChatFinish(
  listener: (chatId: string) => void
): () => void {
  finishListeners.add(listener);
  return () => {
    finishListeners.delete(listener);
  };
}

function emitFinish(chatId: string): void {
  for (const listener of finishListeners) {
    listener(chatId);
  }
}

/* ---------------------------------- activity --------------------------------- */

export interface ActiveChatActivity {
  readonly chatId: string;
  readonly streaming: boolean;
  readonly title: string;
}

const activity = new Map<string, ActiveChatActivity>();
const activityListeners = new Set<() => void>();

/** Snapshot must be referentially stable between store changes or
 * useSyncExternalStore re-renders forever (maximum update depth). */
const EMPTY_STREAMING_SNAPSHOT: readonly ActiveChatActivity[] = [];
let streamingSnapshot: readonly ActiveChatActivity[] = EMPTY_STREAMING_SNAPSHOT;
let streamingSnapshotDirty = true;

function emitActivityChange(): void {
  streamingSnapshotDirty = true;
  for (const listener of activityListeners) {
    listener();
  }
}

export function subscribeToChatActivity(listener: () => void): () => void {
  activityListeners.add(listener);
  return () => {
    activityListeners.delete(listener);
  };
}

/** Snapshot consumed through React's useSyncExternalStore. Rebuilt only when
 * the activity store changed since the previous call. */
export function getStreamingChatsSnapshot(): readonly ActiveChatActivity[] {
  if (streamingSnapshotDirty) {
    streamingSnapshot = [...activity.values()].filter(
      (entry) => entry.streaming
    );
    streamingSnapshotDirty = false;
  }
  return streamingSnapshot;
}

export function markChatStreaming(chatId: string, title: string): void {
  const streaming = true;
  const nextTitle = title === "" ? "Untitled chat" : title;
  const existing = activity.get(chatId);
  if (
    existing !== undefined &&
    existing.streaming === streaming &&
    existing.title === nextTitle
  ) {
    // Called once per token by a watching component; emitting every time
    // would rebuild the sidebar snapshot and re-render it per token.
    return;
  }
  activity.set(chatId, { chatId, streaming, title: nextTitle });
  emitActivityChange();
}

export function markChatIdle(chatId: string): void {
  const existing = activity.get(chatId);
  if (existing === undefined) {
    return;
  }
  activity.delete(chatId);
  emitActivityChange();
}

/**
 * Drops every user-scoped chat instance and marker. Call on sign-out or when
 * the authenticated user changes; component subscriptions are left intact so
 * their existing cleanup can run.
 */
export function resetChatRuntime(): void {
  for (const timer of resumeTimers.values()) {
    window.clearTimeout(timer);
  }
  resumeTimers.clear();
  instances.clear();
  stoppedChatIds.clear();
  resumeAttempts.clear();
  activity.clear();
  chatStreamErrors.clear();
  unsavedChatId = null;
  emitActivityChange();
  emitChatStreamErrorChange();
}

/**
 * Identity for the unsaved conversation at /chat. Stable across navigation
 * so the composer draft (and the cached Chat instance, in-flight stream
 * included) survive route remounts; only an explicit "New chat" rotates it.
 */
export function getUnsavedChatId(): string {
  if (unsavedChatId === null) {
    unsavedChatId = crypto.randomUUID();
  }
  return unsavedChatId;
}

/** Rotates the unsaved chat identity: the deliberate "start over" action. */
export function rotateUnsavedChatId(): string {
  unsavedChatId = crypto.randomUUID();
  return unsavedChatId;
}

/**
 * Drops every runtime trace of a chat that was deleted on the server. If the
 * deleted chat was the cached unsaved conversation, rotate that identity so a
 * later /chat visit cannot resurrect it.
 */
export function forgetDeletedChat(chatId: string): void {
  clearResumeTimer(chatId);
  stoppedChatIds.delete(chatId);
  resumeAttempts.delete(chatId);
  instances.delete(chatId);
  const hadError = chatStreamErrors.delete(chatId);
  const hadActivity = activity.delete(chatId);
  if (unsavedChatId === chatId) {
    unsavedChatId = crypto.randomUUID();
  }
  if (hadActivity) {
    emitActivityChange();
  }
  if (hadError) {
    emitChatStreamErrorChange();
  }
}

/** Guarantees the next /chat mount is a fresh, empty conversation. */
export function startEmptyChat(): void {
  unsavedChatId = crypto.randomUUID();
}

/**
 * True when the given chat is the one currently on screen. On the `/chat`
 * route a brand-new conversation keeps its client-side unsaved id even after
 * the server persists it, so that route matches by unsaved id too.
 */
export function isViewingChat(chatId: string): boolean {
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
): Chat<UIMessage> {
  const existing = instances.get(chatId);
  if (existing !== undefined) {
    // The instance carries newer state than any server snapshot (an
    // in-flight or recently finished stream); never re-seed it.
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
      // The run is detached from the request: a dropped connection must
      // reconnect to the committed replay instead of surfacing a dead chat.
      // Bounded so a persistent 4xx/5xx cannot loop forever. The replay
      // tail's cap signal is a scheduled continuation, not a failure — a
      // live long-running stream keeps reconnecting without consuming one
      // of the retries.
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
        // The runtime may have been reset (sign-out / account switch) or the
        // instance evicted while the timer was pending: never resume a stale
        // conversation with the next user's session.
        if (instances.get(chatId) !== instance || stoppedChatIds.has(chatId)) {
          return;
        }
        void (async () => {
          instance.clearError();
          try {
            await instance.resumeStream();
          } catch {
            // A failed resume keeps the local transcript; the next mount
            // retries through `useChat({ resume: true })`.
          }
        })();
      }, delayMs);
      resumeTimers.set(chatId, timer);
    },
  });
  instances.set(chatId, created);
  return created;
}

/* ---------------------------- instance event wiring --------------------------- */
