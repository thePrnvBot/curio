import type { ChatAttachmentData } from "@curio/ui/components/ai-elements/attachments";
import { MessageContent } from "@curio/ui/components/ai-elements/message";
import type { MessageResponseProps } from "@curio/ui/components/ai-elements/message-response";
import {
  Reasoning,
  ReasoningTrigger,
} from "@curio/ui/components/ai-elements/reasoning";
import { isToolUIPart } from "ai";
import type { ToolUIPart, UIMessage } from "ai";
import { Option } from "effect";
import type { ReactNode } from "react";

import { ArtifactInlineView } from "@/components/chat/chat-artifact-card";
import { InlineFilePartView } from "@/components/chat/chat-file-media";
import {
  groupCourseCreationParts,
  isCourseCreationToolPart,
  isGroupableToolPart,
  renderGroupedToolParts,
  renderToolPart,
} from "@/components/chat/chat-message-tools";
import { CourseCreationCard } from "@/components/chat/chat-notes";
import { GitHubRepoLink } from "@/components/chat/github-repo-chip";
import { MessageResponse, ReasoningContent } from "@/components/lazy-markdown";
import { RabbitHolePromptNote } from "@/components/rabbit-hole/rabbit-hole-prompt-note";
import { toArtifactData } from "@/utils/chat-schemas";
import { parseRabbitHoleUserPrompt } from "@/utils/rabbit-hole-prompt";

type MessagePart = UIMessage["parts"][number];

const USER_MESSAGE_COMPONENTS: NonNullable<MessageResponseProps["components"]> =
  {
    a: GitHubRepoLink,
  };

function renderInlinePart(
  part: MessagePart,
  partIndex: number,
  isStreaming: boolean,
  mergedReasoning?: {
    readonly isStreaming: boolean;
    readonly text: string;
  }
) {
  if (part.type === "text") {
    return part.text.length > 0 ? (
      <MessageResponse key={partIndex}>{part.text}</MessageResponse>
    ) : null;
  }

  if (part.type === "reasoning") {
    const reasoningText = mergedReasoning?.text ?? part.text;

    const reasoningIsStreaming =
      mergedReasoning?.isStreaming ??
      (part.state === "streaming" && isStreaming);

    if (reasoningText.trim().length === 0) {
      return null;
    }

    return (
      <Reasoning
        defaultOpen={false}
        isStreaming={reasoningIsStreaming}
        key={partIndex}
      >
        <ReasoningTrigger />
        <ReasoningContent>{reasoningText}</ReasoningContent>
      </Reasoning>
    );
  }

  return null;
}

function groupToolParts(parts: readonly MessagePart[]) {
  const groupedToolParts = new Map<string, ToolUIPart[]>();

  for (const part of parts) {
    if (!isGroupableToolPart(part)) {
      continue;
    }

    const existing = groupedToolParts.get(part.type);

    if (existing === undefined) {
      groupedToolParts.set(part.type, [part]);
    } else {
      existing.push(part);
    }
  }

  return groupedToolParts;
}

function summarizeReasoning(parts: readonly MessagePart[]) {
  let firstIndex = -1;
  let isStreaming = false;
  let text = "";

  for (const [partIndex, part] of parts.entries()) {
    if (part.type !== "reasoning") {
      continue;
    }

    if (firstIndex === -1) {
      firstIndex = partIndex;
    }

    if (part.state === "streaming") {
      isStreaming = true;
    }

    const trimmed = part.text.trim();

    if (trimmed !== "") {
      text = text === "" ? trimmed : `${text}\n\n${trimmed}`;
    }
  }

  return { firstIndex, isStreaming, text };
}

function isStructuralPart(part: MessagePart) {
  return (
    part.type === "data-artifact" || part.type === "file" || isToolUIPart(part)
  );
}

function renderStructuralPart(part: MessagePart, partIndex: number) {
  const structuralKey = `artifact-structural-${partIndex}`;

  if (part.type === "data-artifact") {
    const inlineArtifactData = toArtifactData(part.data);

    if (Option.isNone(inlineArtifactData)) {
      return null;
    }

    return (
      <ArtifactInlineView data={inlineArtifactData.value} key={structuralKey} />
    );
  }

  if (part.type === "file") {
    const fileEntry: ChatAttachmentData = {
      filename: part.filename,
      id: `file-${partIndex}`,
      mediaType: part.mediaType,
      url: part.url,
    };

    return <InlineFilePartView fileEntry={fileEntry} key={structuralKey} />;
  }

  if (!isToolUIPart(part) || part.type === "dynamic-tool") {
    return null;
  }

  return renderToolPart(part, structuralKey);
}

function renderUserMessageParts(message: UIMessage) {
  const rendered: ReactNode[] = [];
  const hasFileParts = message.parts.some((part) => part.type === "file");

  for (const [partIndex, part] of message.parts.entries()) {
    if (part.type === "text" && part.text.length > 0) {
      if (
        hasFileParts &&
        part.text.trim().toLowerCase() === "sent with attachments"
      ) {
        continue;
      }

      const rabbitHolePrompt = parseRabbitHoleUserPrompt(part.text);

      if (rabbitHolePrompt !== null) {
        rendered.push(
          <div className="ml-auto w-full" key={`user-rabbit-${partIndex}`}>
            <RabbitHolePromptNote prompt={rabbitHolePrompt} />
          </div>
        );
        continue;
      }

      rendered.push(
        <MessageContent
          className="wrap-anywhere"
          key={`user-text-${partIndex}`}
        >
          <MessageResponse components={USER_MESSAGE_COMPONENTS}>
            {part.text}
          </MessageResponse>
        </MessageContent>
      );
      continue;
    }

    if (part.type === "file") {
      const fileEntry: ChatAttachmentData = {
        filename: part.filename,
        id: `user-file-${partIndex}`,
        mediaType: part.mediaType,
        url: part.url,
      };

      rendered.push(
        <div
          className="ml-auto w-fit max-w-full"
          key={`user-file-${partIndex}`}
        >
          <InlineFilePartView fileEntry={fileEntry} />
        </div>
      );
    }
  }

  return rendered;
}

export function renderMessageParts(message: UIMessage, isStreaming: boolean) {
  if (message.role === "user") {
    return renderUserMessageParts(message);
  }

  const rendered: ReactNode[] = [];
  let inlineNodes: ReactNode[] = [];
  let inlineStart: number | null = null;

  const flushInlineNodes = () => {
    if (inlineNodes.length === 0) {
      return;
    }

    rendered.push(
      <MessageContent
        className="wrap-anywhere"
        key={`inline-${inlineStart ?? 0}`}
      >
        {inlineNodes}
      </MessageContent>
    );
    inlineNodes = [];
    inlineStart = null;
  };

  const groupedToolParts = groupToolParts(message.parts);
  const courseGroups = groupCourseCreationParts(message.parts);
  const reasoning = summarizeReasoning(message.parts);

  for (const [partIndex, part] of message.parts.entries()) {
    if (part.type === "reasoning" && partIndex !== reasoning.firstIndex) {
      continue;
    }

    if (isCourseCreationToolPart(part)) {
      const courseParts = courseGroups.get(partIndex);

      if (courseParts !== undefined) {
        flushInlineNodes();
        rendered.push(
          <CourseCreationCard
            key={`course-creation-${partIndex}`}
            parts={courseParts}
          />
        );
      }

      continue;
    }

    if (isStructuralPart(part)) {
      let structuralNode: ReactNode = null;

      if (isGroupableToolPart(part)) {
        const group = groupedToolParts.get(part.type) ?? [part];

        if (group[0] !== part) {
          continue;
        }

        flushInlineNodes();
        structuralNode =
          group.length > 1
            ? renderGroupedToolParts(group, `artifact-structural-${partIndex}`)
            : renderStructuralPart(part, partIndex);
      } else {
        flushInlineNodes();
        structuralNode = renderStructuralPart(part, partIndex);
      }

      if (structuralNode !== null && structuralNode !== undefined) {
        rendered.push(structuralNode);
      }

      continue;
    }

    inlineStart ??= partIndex;

    const inlineNode = renderInlinePart(
      part,
      partIndex,
      isStreaming,
      part.type === "reasoning" && partIndex === reasoning.firstIndex
        ? {
            isStreaming: reasoning.isStreaming && isStreaming,
            text: reasoning.text,
          }
        : undefined
    );

    if (inlineNode !== null && inlineNode !== undefined) {
      inlineNodes.push(inlineNode);
    }
  }

  flushInlineNodes();

  return rendered;
}
