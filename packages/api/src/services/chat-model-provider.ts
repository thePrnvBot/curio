import type { LanguageModel } from "ai";
import { Context } from "effect";
import type { Effect } from "effect";

import type { ModelCredentialRequired } from "../domain/model-credential-required";

export interface ChatModelProviderContract {
  /**
   * Resolves the chat model for one conversation. Some gateways (e.g.
   * OpenCode Go) route requests with a per-conversation session header, so the
   * chat id is part of the contract.
   *
   * Fails with `ModelCredentialRequired` when the resolved provider needs a
   * saved credential that is absent — a custom endpoint without a usable key
   * must fail closed instead of throwing or forwarding a deployment key.
   */
  readonly getChatModel: (
    chatId: string
  ) => Effect.Effect<LanguageModel, ModelCredentialRequired>;
}

export class ChatModelProvider extends Context.Service<
  ChatModelProvider,
  ChatModelProviderContract
>()("curio/ChatModelProvider") {}
