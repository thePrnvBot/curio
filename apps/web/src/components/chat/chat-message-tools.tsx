import {
  CREATE_COURSE_TOOL_NAME,
  CREATE_LESSON_TOOL_NAME,
} from "@curio/api/domain/tool-contracts";
import {
  Tool,
  ToolContent,
  ToolErrorDisplay,
  ToolHeader,
} from "@curio/ui/components/ai-elements/tool";
import { isToolUIPart } from "ai";
import type { ToolUIPart, UIMessage } from "ai";
import { Option } from "effect";

import { ArtifactInlineView } from "@/components/chat/chat-artifact-card";
import { ArtifactToolView } from "@/components/chat/chat-artifact-tool-card";
import {
  CourseCreatedNote,
  LessonChunkNote,
} from "@/components/chat/chat-notes";
import { WebToolView } from "@/components/chat/chat-web-tools";
import { RabbitHoleToolCard } from "@/components/rabbit-hole/rabbit-hole-tool-card";
import { toolFailureMessage } from "@/utils/chat-error-state";
import {
  toArtifactData,
  toCourseCreatedData,
  toLessonChunkData,
} from "@/utils/chat-schemas";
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

function CourseToolFailureCard({
  part,
  title,
}: {
  part: ToolUIPart;
  title: string;
}) {
  return (
    <Tool defaultOpen={false} key={part.toolCallId}>
      <ToolHeader state={part.state} title={title} type={part.type} />
      <ToolContent>
        <ToolErrorDisplay>
          {toolFailureMessage(part, {
            denied: `${title} was not approved.`,
            error: `${title} failed before the course could be updated.`,
          })}
        </ToolErrorDisplay>
      </ToolContent>
    </Tool>
  );
}

function renderCreateCoursePart(part: ToolUIPart, structuralKey: string) {
  if (part.state === "output-error" || part.state === "output-denied") {
    return (
      <div className="w-full" key={structuralKey}>
        <CourseToolFailureCard part={part} title="Create course" />
      </div>
    );
  }

  if (part.state !== "output-available") {
    return null;
  }

  const createdCourseData = toCourseCreatedData(part.output);

  if (Option.isNone(createdCourseData)) {
    return null;
  }

  return (
    <div className="w-full" key={structuralKey}>
      <CourseCreatedNote courseData={createdCourseData.value} />
    </div>
  );
}

function renderCreateLessonPart(part: ToolUIPart, structuralKey: string) {
  if (part.state === "output-error" || part.state === "output-denied") {
    return (
      <div className="w-full" key={structuralKey}>
        <CourseToolFailureCard part={part} title="Fill lesson" />
      </div>
    );
  }

  if (part.state !== "output-available") {
    return null;
  }

  const lessonChunkData = toLessonChunkData(part.output);

  if (Option.isNone(lessonChunkData)) {
    return null;
  }

  return (
    <div className="w-full" key={structuralKey}>
      <LessonChunkNote
        position={lessonChunkData.value.position}
        title={lessonChunkData.value.title}
      />
    </div>
  );
}

export function isGroupableToolPart(part: MessagePart): part is ToolUIPart {
  return isToolUIPart(part) && GROUPABLE_TOOL_TYPES.has(part.type);
}

export function renderToolPart(part: ToolUIPart, structuralKey: string) {
  if (part.type === `tool-${CREATE_COURSE_TOOL_NAME}`) {
    return renderCreateCoursePart(part, structuralKey);
  }

  if (part.type === `tool-${CREATE_LESSON_TOOL_NAME}`) {
    return renderCreateLessonPart(part, structuralKey);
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
