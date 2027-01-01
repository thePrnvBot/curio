import {
  CREATE_COURSE_TOOL_NAME,
  CREATE_LESSON_TOOL_NAME,
} from "@curio/api/domain/tool-contracts";
import { isToolUIPart } from "ai";
import type { ToolUIPart, UIMessage } from "ai";
import { Option } from "effect";

import { ArtifactInlineView } from "@/components/chat/chat-artifact-card";
import { ArtifactToolView } from "@/components/chat/chat-artifact-tool-card";
import { WebToolView } from "@/components/chat/chat-web-tools";
import { RabbitHoleToolCard } from "@/components/rabbit-hole/rabbit-hole-tool-card";
import { toArtifactData } from "@/utils/chat-schemas";
import type { ArtifactUIData } from "@/utils/ui-messages";

type MessagePart = UIMessage["parts"][number];

const TOOL_WEB_SEARCH = "tool-web_search";
const TOOL_WEB_READ = "tool-web_read";
const TOOL_RABBIT_HOLE = "tool-start_rabbit_hole";
const TOOL_CREATE_ARTIFACT = "tool-create_artifact";

const GROUPABLE_TOOL_TYPES: ReadonlySet<string> = new Set([
  TOOL_WEB_SEARCH,
  TOOL_WEB_READ,
  TOOL_RABBIT_HOLE,
  TOOL_CREATE_ARTIFACT,
]);

type CourseCreationToolType =
  | `tool-${typeof CREATE_COURSE_TOOL_NAME}`
  | `tool-${typeof CREATE_LESSON_TOOL_NAME}`;

export function isCourseCreationToolPart(
  part: MessagePart
): part is ToolUIPart & { readonly type: CourseCreationToolType } {
  return (
    isToolUIPart(part) &&
    (part.type === `tool-${CREATE_COURSE_TOOL_NAME}` ||
      part.type === `tool-${CREATE_LESSON_TOOL_NAME}`)
  );
}

export function groupCourseCreationParts(parts: readonly MessagePart[]) {
  const groups = new Map<number, ToolUIPart[]>();
  let currentGroup: ToolUIPart[] | null = null;

  for (const [partIndex, part] of parts.entries()) {
    if (!isCourseCreationToolPart(part)) {
      continue;
    }

    if (
      part.type === `tool-${CREATE_COURSE_TOOL_NAME}` ||
      currentGroup === null
    ) {
      currentGroup = [];
      groups.set(partIndex, currentGroup);
    }

    currentGroup.push(part);
  }

  return groups;
}

export function isGroupableToolPart(part: MessagePart): part is ToolUIPart {
  return isToolUIPart(part) && GROUPABLE_TOOL_TYPES.has(part.type);
}

export function renderToolPart(part: ToolUIPart, structuralKey: string) {
  if (isCourseCreationToolPart(part)) {
    return null;
  }

  if (part.type === TOOL_WEB_SEARCH || part.type === TOOL_WEB_READ) {
    return <WebToolView key={structuralKey} parts={[part]} />;
  }

  if (part.type === TOOL_RABBIT_HOLE) {
    return <RabbitHoleToolCard key={structuralKey} parts={[part]} />;
  }

  if (part.type !== TOOL_CREATE_ARTIFACT) {
    return null;
  }

  const publishedArtifactData =
    part.state === "output-available"
      ? toArtifactData(part.input)
      : Option.none<ArtifactUIData>();

  return (
    <div className="w-full space-y-2" key={structuralKey}>
      <ArtifactToolView
        hideArtifact={Option.isSome(publishedArtifactData)}
        parts={[part]}
      />
      {Option.isSome(publishedArtifactData) && (
        <ArtifactInlineView data={publishedArtifactData.value} />
      )}
    </div>
  );
}

export function renderGroupedToolParts(
  parts: readonly ToolUIPart[],
  structuralKey: string
) {
  const [firstPart] = parts;

  if (firstPart === undefined) {
    return null;
  }

  if (firstPart.type === TOOL_WEB_SEARCH || firstPart.type === TOOL_WEB_READ) {
    return <WebToolView key={structuralKey} parts={parts} />;
  }

  if (firstPart.type === TOOL_RABBIT_HOLE) {
    return <RabbitHoleToolCard key={structuralKey} parts={parts} />;
  }

  if (firstPart.type !== TOOL_CREATE_ARTIFACT) {
    return null;
  }

  const publishedArtifacts = parts.flatMap((part) => {
    if (part.state !== "output-available") {
      return [];
    }

    const artifactData = toArtifactData(part.input);

    return Option.isSome(artifactData) ? [artifactData.value] : [];
  });

  return (
    <div className="w-full space-y-2" key={structuralKey}>
      <ArtifactToolView
        hideArtifact={publishedArtifacts.length > 0}
        parts={parts}
      />
      {publishedArtifacts.map((artifactData, artifactIndex) => (
        <ArtifactInlineView
          data={artifactData}
          key={`${firstPart.toolCallId}-artifact-${artifactIndex}`}
        />
      ))}
    </div>
  );
}
