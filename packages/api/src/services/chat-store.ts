import type { UIMessage } from "ai";
import type { Effect } from "effect";
import { Context } from "effect";

import type {
  ChatDetail,
  ChatMessageRecord,
  ChatNotFound,
  ChatOperationFailed,
  ChatSummary,
  StoredConversationMessages,
} from "../domain/chat";

export interface ChatStoreContract {
  /** Appends one message without rewriting newer transcript rows. Repeating
   * the same message id is an idempotent no-op. */
  readonly appendMessage: (
    chatId: string,
    message: Pick<UIMessage, "id" | "role" | "parts">
  ) => Effect.Effect<void, ChatNotFound | ChatOperationFailed>;
  readonly listChats: () => Effect.Effect<
    readonly ChatSummary[],
    ChatOperationFailed
  >;
  readonly getChat: (
    chatId: string
  ) => Effect.Effect<ChatDetail, ChatNotFound | ChatOperationFailed>;
  readonly deleteChat: (
    chatId: string
  ) => Effect.Effect<void, ChatNotFound | ChatOperationFailed>;
  readonly ensureChat: (
    chatId: string
  ) => Effect.Effect<void, ChatNotFound | ChatOperationFailed>;
  readonly setMessageTitle: (
    chatId: string,
    title: string
  ) => Effect.Effect<void, ChatOperationFailed>;
  readonly replaceMessages: (
    messages: StoredConversationMessages
  ) => Effect.Effect<void, ChatNotFound | ChatOperationFailed>;
  readonly listMessageRecords: (
    chatId: string
  ) => Effect.Effect<
    readonly ChatMessageRecord[],
    ChatNotFound | ChatOperationFailed
  >;
}

export class ChatStore extends Context.Service<ChatStore, ChatStoreContract>()(
  "curio/ChatStore"
) {}
