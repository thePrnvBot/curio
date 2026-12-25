import { ASK_USER_TOOL_NAME } from "@curio/api/infrastructure/ask-user-tool";
import { isToolUIPart } from "ai";
import type { DynamicToolUIPart, ToolUIPart, UIMessage } from "ai";

import { isRunTailCapSignal } from "./chat-stream-signals";

/** Copy shown when a stream fails without a provider-specific message. */
export const CHAT_STREAM_FAILURE_TEXT =
  "The Director hit a problem while answering. Your saved conversation is intact — try again.";

/** Copy shown when the browser could not reach the chat endpoint at all. */
export const CHAT_CONNECTION_FAILURE_TEXT =
  "Couldn't reach the Director. Check your connection and try again.";

/** Tool error text for calls that were still in flight when the stream died. */
export const INTERRUPTED_TOOL_ERROR_TEXT =
  "The Director stopped before this step finished.";

/** Fallback copy for a tool call the learner declined. */
export const DENIED_TOOL_ERROR_TEXT = "This step was not approved.";

const ASK_USER_PART_TYPE = `tool-${ASK_USER_TOOL_NAME}`;

const MAX_ERROR_COPY_LENGTH = 400;

const CONNECTION_FAILURE_FRAGMENTS = [
  "failed to fetch",
  "fetch failed",
  "networkerror",
  "network request failed",
  "load failed",
] as const;

function clampErrorCopy(text: string): string {
  return text.length > MAX_ERROR_COPY_LENGTH
    ? `${text.slice(0, MAX_ERROR_COPY_LENGTH - 1)}…`
    : text;
}

/**
 * Normalizes raw transport error text into something a learner can read.
 * The SDK exposes a non-OK HTTP response's body verbatim on
 * `APICallError.message`; our routes answer `{ "error": "..." }` JSON, so
 * showing the raw message leaks JSON braces (or a proxy HTML page) into the
 * error banner/toast.
 */
function readableErrorCopy(rawMessage: string): string | null {
  const trimmed = rawMessage.trim();
  if (trimmed === "") {
    return null;
  }
  const lowered = trimmed.toLowerCase();
  if (
    CONNECTION_FAILURE_FRAGMENTS.some((fragment) =>
      lowered.includes(fragment)
    )
  ) {
    return CHAT_CONNECTION_FAILURE_TEXT;
  }
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === "object" && parsed !== null) {
        const errorField = "error" in parsed ? parsed.error : undefined;
        if (typeof errorField === "string" && errorField.trim() !== "") {
          return clampErrorCopy(errorField.trim());
        }
        const messageField = "message" in parsed ? parsed.message : undefined;
        if (typeof messageField === "string" && messageField.trim() !== "") {
          return clampErrorCopy(messageField.trim());
        }
      }
    } catch {
      // Malformed body: fall through to the generic failure copy.
    }
    return null;
  }
  if (trimmed.startsWith("<")) {
    return null;
  }
  return clampErrorCopy(trimmed);
}

function isTerminalToolState(state: ToolUIPart["state"]): boolean {
  return (
    state === "output-available" ||
    state === "output-error" ||
    state === "output-denied"
  );
}

/**
 * Human-readable failure copy for a tool part. `output-error` may arrive with
 * an empty error text from older transcripts; `output-denied` carries the
 * refusal reason on `approval`. Never returns an empty string for a failed
 * part, so cards never render an empty error body.
 */
export function toolFailureMessage(
  part: ToolUIPart,
  fallback?: { readonly denied?: string; readonly error?: string }
): string {
  if (part.state === "output-denied") {
    const reason = part.approval.reason?.trim();
    return reason !== undefined && reason.length > 0
      ? reason
      : (fallback?.denied ?? DENIED_TOOL_ERROR_TEXT);
  }
  if (part.state === "output-error") {
    const text = part.errorText.trim();
    return text.length > 0
      ? text
      : (fallback?.error ?? INTERRUPTED_TOOL_ERROR_TEXT);
  }
  return fallback?.error ?? INTERRUPTED_TOOL_ERROR_TEXT;
}

function toInterruptedToolError(
  part: ToolUIPart | DynamicToolUIPart
): ToolUIPart | DynamicToolUIPart {
  const input = "input" in part ? part.input : undefined;
  const common = {
    ...(part.callProviderMetadata === undefined
      ? {}
      : { callProviderMetadata: part.callProviderMetadata }),
    ...(part.providerExecuted === undefined
      ? {}
      : { providerExecuted: part.providerExecuted }),
    ...(part.title === undefined ? {} : { title: part.title }),
    ...(part.toolMetadata === undefined
      ? {}
      : { toolMetadata: part.toolMetadata }),
    errorText: INTERRUPTED_TOOL_ERROR_TEXT,
    input,
    state: "output-error" as const,
    toolCallId: part.toolCallId,
  };
  if (part.type === "dynamic-tool") {
    return {
      ...common,
      toolName: part.toolName,
      type: "dynamic-tool",
    } as DynamicToolUIPart;
  }
  return { ...common, type: part.type } as ToolUIPart;
}

export interface SettleInterruptedToolPartsOptions {
  /**
   * Keep a completed `ask_user` call waiting for answers. Only false when the
   * run itself failed, which makes any open questionnaire stale.
   */
  readonly preservePendingQuestions?: boolean;
  /**
   * Leave the trailing assistant message untouched because its stream is
   * still live (or about to reconnect after a transport cap signal).
   */
  readonly keepLastAssistantActive?: boolean;
}

/**
 * Converts tool calls left mid-flight by an interrupted stream into explicit
 * `output-error` parts. Without this, persisted or displayed tool cards stay
 * "Pending" / "Running" forever after the stream that owned them is gone.
 */
export function settleInterruptedToolParts(
  messages: readonly UIMessage[],
  options: SettleInterruptedToolPartsOptions = {}
): UIMessage[] {
  const {
    keepLastAssistantActive = false,
    preservePendingQuestions = true,
  } = options;
  let changedAny = false;
  const settledMessages = messages.map((message, messageIndex) => {
    if (message.role !== "assistant") {
      return message;
    }
    if (keepLastAssistantActive && messageIndex === messages.length - 1) {
      return message;
    }
    let changed = false;
    const parts = message.parts.map((part) => {
      if (!isToolUIPart(part) || isTerminalToolState(part.state)) {
        return part;
      }
      if (
        preservePendingQuestions &&
        part.type === ASK_USER_PART_TYPE &&
        part.state === "input-available"
      ) {
        return part;
      }
      changed = true;
      return toInterruptedToolError(part);
    });
    if (!changed) {
      return message;
    }
    changedAny = true;
    return { ...message, parts };
  });
  return changedAny ? settledMessages : [...messages];
}

/**
 * Adds a visible failure note to the trailing assistant message before it is
 * persisted. The live client already shows an inline error banner; the note
 * keeps a reloaded transcript from presenting a truncated answer as complete.
 */
export function appendAssistantFailureNote(
  messages: readonly UIMessage[],
  note: string = CHAT_STREAM_FAILURE_TEXT
): UIMessage[] {
  const lastIndex = messages.length - 1;
  const last = messages[lastIndex];
  if (last?.role !== "assistant") {
    return [...messages];
  }
  if (
    last.parts.some((part) => part.type === "text" && part.text === note)
  ) {
    return [...messages];
  }
  const updated: UIMessage = {
    ...last,
    parts: [...last.parts, { text: note, type: "text" }],
  };
  return [...messages.slice(0, lastIndex), updated];
}

/**
 * User-facing stream error message, or null when there is nothing to show
 * (no error, or the silent tail-cap reconnect signal).
 */
export function userFacingStreamError(error: unknown): string | null {
  if (error === undefined || error === null) {
    return null;
  }
  if (error instanceof Error) {
    if (isRunTailCapSignal(error.message)) {
      return null;
    }
    return readableErrorCopy(error.message) ?? CHAT_STREAM_FAILURE_TEXT;
  }
  if (typeof error === "string") {
    if (isRunTailCapSignal(error)) {
      return null;
    }
    return readableErrorCopy(error) ?? CHAT_STREAM_FAILURE_TEXT;
  }
  return CHAT_STREAM_FAILURE_TEXT;
}
