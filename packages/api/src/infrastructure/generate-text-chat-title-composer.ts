import { Output, generateText } from "ai";
import type { LanguageModel } from "ai";
import { Effect } from "effect";
import { z } from "zod";

import { TitleCompositionFailed } from "../domain/chat-title";
import type {
  ChatTitleCompositionRequest,
  ChatTitleCompositionResult,
} from "../domain/chat-title";
import type { ModelCredentialRequired } from "../domain/model-credential-required";
import {
  CHAT_TITLE_PROMPT_VERSION,
  CHAT_TITLE_SCHEMA_VERSION,
} from "../domain/prompt-versions";
import type { ChatTitleComposerContract } from "../services/chat-title-composer";

const TITLE_SCHEMA = z.object({
  title: z
    .string()
    .min(1)
    .max(80)
    .describe(
      "A short, specific, human-friendly conversation title of at most six words"
    ),
});

const TITLE_INSTRUCTIONS =
  "You write concise, specific conversation titles. " +
  "Describe the user's goal rather than the topic generically. " +
  "Do not use quotation marks, trailing punctuation, or prefixes like 'Chat:'.";

export interface GenerateTextChatTitleComposerConfig {
  readonly resolveChatModel: Effect.Effect<
    LanguageModel,
    ModelCredentialRequired
  >;
}

export function createGenerateTextChatTitleComposer(
  config: GenerateTextChatTitleComposerConfig
) {
  return {
    compose: (request: ChatTitleCompositionRequest) =>
      Effect.gen(function* composeTitle() {
        const model = yield* config.resolveChatModel.pipe(
          Effect.catchTag("ModelCredentialRequired", (credentialFailure) =>
            Effect.fail(
              new TitleCompositionFailed({
                cause: credentialFailure,
                chatId: request.chatId,
              })
            )
          )
        );

        const structuredTitle: ChatTitleCompositionResult =
          yield* Effect.tryPromise({
            catch: (cause: unknown) =>
              new TitleCompositionFailed({
                cause,
                chatId: request.chatId,
              }),
            try: async () => {
              const generationResult = await generateText({
                instructions: TITLE_INSTRUCTIONS,
                model,
                output: Output.object({
                  description: "A short conversation title.",
                  name: "ChatTitle",
                  schema: TITLE_SCHEMA,
                }),
                prompt:
                  `User request:\n${request.userText.slice(0, 2000)}\n\n` +
                  `Assistant reply (excerpt):\n${request.assistantText.slice(0, 2000)}`,
              });

              return generationResult.output;
            },
          });

        return {
          ...structuredTitle,
          generation: {
            promptVersion: CHAT_TITLE_PROMPT_VERSION,
            schemaVersion: CHAT_TITLE_SCHEMA_VERSION,
          },
        };
      }),
  } satisfies ChatTitleComposerContract;
}
