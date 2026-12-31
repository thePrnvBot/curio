import {
  PromptInput,
  PromptInputActionAddAttachmentsButton,
  PromptInputBody,
  PromptInputButton,
  PromptInputFooter,
  PromptInputProvider,
  PromptInputSubmit,
  PromptInputTools,
  usePromptInputController,
} from "@curio/ui/components/ai-elements/prompt-input";
import type { PromptInputMessage } from "@curio/ui/components/ai-elements/prompt-input";
import type { ChatStatus } from "ai";
import { Option } from "effect";
import { ClockIcon, PanelRightIcon, XIcon } from "lucide-react";
import { useEffect } from "react";
import type { RefObject } from "react";
import { toast } from "sonner";

import { ChatDraftSync } from "@/components/chat/chat-draft";
import { PromptInputAttachmentsDisplay } from "@/components/chat/chat-input-attachments";
import {
  PromptInputReposDisplay,
  PromptInputTextareaWithGitHubRepos,
} from "@/components/chat/chat-input-repos";
import { PendingQuestionsPanel } from "@/components/chat/chat-questions";
import {
  CHAT_ATTACHMENT_ACCEPT,
  MAX_CHAT_ATTACHMENT_BYTES,
} from "@/utils/chat-attachments";
import type { PendingQuestions } from "@/utils/chat-schemas";
import type { GitHubRepoRef } from "@/utils/github-repos";
import { shouldShowToast } from "@/utils/toast-dedupe";

export interface ChatComposerApi {
  setInput: (value: string) => void;
  value: string;
}

function ChatComposerBridge({
  apiRef,
}: {
  apiRef: RefObject<ChatComposerApi | null>;
}) {
  const { textInput } = usePromptInputController();
  useEffect(() => {
    apiRef.current = {
      setInput: textInput.setInput,
      value: textInput.value,
    };
  }, [apiRef, textInput]);

  return null;
}

function QueuedMessages({
  messages,
  onRemove,
}: {
  readonly messages: readonly PromptInputMessage[];
  readonly onRemove: (messageIndex: number) => void;
}) {
  return (
    <>
      {messages.map((message, messageIndex) => (
        <div
          className="border-border bg-muted/30 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
          key={`queued-${messageIndex}`}
        >
          <ClockIcon
            aria-hidden="true"
            className="text-muted-foreground size-3.5 shrink-0"
          />
          <span className="text-foreground max-w-[45%] min-w-0 truncate">
            {message.text.trim().length > 0 ? message.text : "Your attachment"}
          </span>
          <span className="text-muted-foreground min-w-0 flex-1 truncate">
            Queued — it will send when the Director finishes
          </span>
          <button
            aria-label="Remove queued message"
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -m-1 shrink-0 rounded-md p-2 transition-colors focus-visible:ring-2 focus-visible:outline-none"
            onClick={() => {
              onRemove(messageIndex);
            }}
            type="button"
          >
            <XIcon aria-hidden="true" className="size-3" />
          </button>
        </div>
      ))}
    </>
  );
}

function ChatPromptInput({
  isStreaming,
  onOpenSessionPanel,
  onPendingAnswers,
  onRemoveStagedRepo,
  onStageRepos,
  onStop,
  onSubmit,
  pendingQuestions,
  stagedRepos,
  status,
}: {
  readonly isStreaming: boolean;
  readonly onOpenSessionPanel: () => void;
  readonly onPendingAnswers: (answersText: string) => void;
  readonly onRemoveStagedRepo: (repo: GitHubRepoRef) => void;
  readonly onStageRepos: (repos: readonly GitHubRepoRef[]) => void;
  readonly onStop: () => void;
  readonly onSubmit: (message: PromptInputMessage) => void;
  readonly pendingQuestions: Option.Option<PendingQuestions>;
  readonly stagedRepos: readonly GitHubRepoRef[];
  readonly status: ChatStatus;
}) {
  return (
    <PromptInput
      accept={CHAT_ATTACHMENT_ACCEPT}
      globalDrop
      maxFiles={5}
      maxFileSize={MAX_CHAT_ATTACHMENT_BYTES}
      multiple
      onError={(submitError) => {
        if (shouldShowToast(submitError.message)) {
          toast.error(submitError.message);
        }
      }}
      onSubmit={onSubmit}
    >
      {Option.isSome(pendingQuestions) ? (
        <PendingQuestionsPanel
          busy={isStreaming}
          onAnswered={onPendingAnswers}
          pendingQuestions={pendingQuestions.value}
        />
      ) : (
        <>
          <PromptInputAttachmentsDisplay />
          <PromptInputReposDisplay
            onRemove={onRemoveStagedRepo}
            repos={stagedRepos}
          />
          <PromptInputBody>
            <PromptInputTextareaWithGitHubRepos
              onStageRepos={onStageRepos}
              placeholder="Ask a question or name a skill to learn"
            />
          </PromptInputBody>
          <PromptInputFooter>
            <PromptInputTools>
              <PromptInputActionAddAttachmentsButton />
              <PromptInputButton
                aria-label="Session files"
                className="lg:hidden"
                onClick={onOpenSessionPanel}
                variant="ghost"
              >
                <PanelRightIcon className="size-4" />
                <span>Files</span>
              </PromptInputButton>
            </PromptInputTools>
            <PromptInputSubmit
              disabled={false}
              onStop={onStop}
              status={status}
            />
          </PromptInputFooter>
        </>
      )}
    </PromptInput>
  );
}

export function ChatComposer({
  composerApiRef,
  draftKey,
  isStreaming,
  onOpenSessionPanel,
  onPendingAnswers,
  onRemoveQueuedMessage,
  onRemoveStagedRepo,
  onStageRepos,
  onStop,
  onSubmit,
  pendingQuestions,
  queuedMessages,
  stagedRepos,
  status,
}: {
  readonly composerApiRef: RefObject<ChatComposerApi | null>;
  readonly draftKey: string;
  readonly isStreaming: boolean;
  readonly onOpenSessionPanel: () => void;
  readonly onPendingAnswers: (answersText: string) => void;
  readonly onRemoveQueuedMessage: (messageIndex: number) => void;
  readonly onRemoveStagedRepo: (repo: GitHubRepoRef) => void;
  readonly onStageRepos: (repos: readonly GitHubRepoRef[]) => void;
  readonly onStop: () => void;
  readonly onSubmit: (message: PromptInputMessage) => void;
  readonly pendingQuestions: Option.Option<PendingQuestions>;
  readonly queuedMessages: readonly PromptInputMessage[];
  readonly stagedRepos: readonly GitHubRepoRef[];
  readonly status: ChatStatus;
}) {
  return (
    <div className="shrink-0 px-5 pb-5">
      <div className="mx-auto w-full max-w-3xl space-y-3">
        <QueuedMessages
          messages={queuedMessages}
          onRemove={onRemoveQueuedMessage}
        />
        <PromptInputProvider>
          <ChatDraftSync draftKey={draftKey} />
          <ChatComposerBridge apiRef={composerApiRef} />
          <ChatPromptInput
            isStreaming={isStreaming}
            onOpenSessionPanel={onOpenSessionPanel}
            onPendingAnswers={onPendingAnswers}
            onRemoveStagedRepo={onRemoveStagedRepo}
            onStageRepos={onStageRepos}
            onStop={onStop}
            onSubmit={onSubmit}
            pendingQuestions={pendingQuestions}
            stagedRepos={stagedRepos}
            status={status}
          />
        </PromptInputProvider>
      </div>
    </div>
  );
}
