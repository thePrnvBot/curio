import { guessMediaTypeFromFilename } from "@curio/api/domain/artifact";
import {
  artifactHeightProbeSchema,
  artifactPayloadSchema,
  artifactToolInputViewSchema,
  askUserInputSchema,
  courseCreatedViewSchema,
  courseScaffoldResultSchema,
  inlineArtifactViewSchema,
  lessonChunkOutputSchema,
  startRabbitHoleOutputSchema,
  webReadToolInputSchema,
  webReadToolOutputSchema,
  webSearchToolInputSchema,
  webSearchToolOutputSchema,
} from "@curio/api/domain/tool-contracts";
import { Option, Schema, SchemaTransformation } from "effect";
import { z } from "zod";

// oxlint-disable-next-line anti-slop/no-unknown-type-aliases -- decoders accept untrusted tool inputs at the boundary
type UntrustedInput = unknown;

function parseAsOption<T>(schema: z.ZodType<T>, input: UntrustedInput) {
  const parsed = schema.safeParse(input);

  const result: Option.Option<T> = parsed.success
    ? Option.some(parsed.data)
    : Option.none<T>();

  return result;
}

export interface ChatAnswerOption {
  readonly question: string;
  readonly options: readonly string[];
}

export interface PendingQuestions {
  readonly intro: string;
  readonly questions: readonly ChatAnswerOption[];
}

export interface ArtifactToolInputView {
  readonly filename: Option.Option<string>;
  readonly mediaType: Option.Option<string>;
  readonly title: Option.Option<string>;
}

export interface InlineArtifactView {
  readonly mediaType: Option.Option<string>;
  readonly title: Option.Option<string>;
}

export interface CourseCreatedView {
  readonly courseId: Option.Option<string>;
  readonly lessonCount: number;
  readonly title: string;
}

/** Inline artifact cards render from tool inputs, data parts, and provider
 * outputs; all three share one decoded shape. A tool input may omit
 * `mediaType` (the publisher infers it from the filename), so the renderer
 * resolves the same fallback instead of dropping the card. */
export function toArtifactData(input: UntrustedInput) {
  return Option.map(parseAsOption(artifactPayloadSchema, input), (decoded) => ({
    content: decoded.content,
    mediaType:
      decoded.mediaType ??
      (decoded.filename === undefined
        ? undefined
        : guessMediaTypeFromFilename(decoded.filename)) ??
      "text/plain",
    reviewUrl: Option.fromNullishOr(decoded.reviewUrl),
    summary: Option.fromNullishOr(decoded.summary),
    title: Option.fromNullishOr(decoded.title),
  }));
}

export function toPendingQuestions(input: UntrustedInput) {
  return Option.flatMap(parseAsOption(askUserInputSchema, input), (decoded) => {
    const usableQuestions = decoded.questions.filter(
      (question) => question.options.length >= 2
    );

    if (usableQuestions.length === 0) {
      return Option.none<PendingQuestions>();
    }

    return Option.some({
      intro: decoded.intro,
      questions: usableQuestions,
    });
  });
}

export function toCourseCreatedData(input: UntrustedInput) {
  return Option.map(
    parseAsOption(courseCreatedViewSchema, input),
    (decoded) => ({
      courseId: Option.fromNullishOr(decoded.course.id),
      lessonCount: decoded.course.lessonCount,
      title: decoded.course.title,
    })
  );
}

export interface LessonChunkView {
  readonly lessonId: Option.Option<string>;
  readonly position: number;
  readonly title: string;
}

const lessonChunkWithIdSchema = lessonChunkOutputSchema.extend({
  lessonId: z.string().optional(),
});

export function toLessonChunkData(input: UntrustedInput) {
  return Option.map(
    parseAsOption(lessonChunkWithIdSchema, input),
    (decoded) => ({
      lessonId: Option.fromNullishOr(decoded.lessonId),
      position: Option.getOrElse(
        Option.fromNullishOr(decoded.position),
        () => 0
      ),
      title: Option.getOrElse(Option.fromNullishOr(decoded.title), () => ""),
    })
  );
}

export interface CourseOutlineInputView {
  readonly sections: readonly {
    readonly lessons: readonly {
      readonly kind: string;
      readonly title: string;
    }[];
    readonly title: string;
  }[];
  readonly title: string;
}

const courseOutlineInputSchema = z.object({
  sections: z.array(
    z.object({
      lessons: z.array(
        z.object({
          kind: z.string(),
          title: z.string(),
        })
      ),
      title: z.string(),
    })
  ),
  title: z.string(),
});

export function toCourseOutlineInput(input: UntrustedInput) {
  return parseAsOption(courseOutlineInputSchema, input);
}

export interface CourseScaffoldLessonView {
  readonly id: string;
  readonly kind: string;
  readonly sectionTitle: string;
  readonly title: string;
}

export interface CourseScaffoldView {
  readonly courseId: Option.Option<string>;
  readonly lessonCount: number;
  readonly lessons: readonly CourseScaffoldLessonView[];
  readonly title: string;
}

export function toCourseScaffoldData(input: UntrustedInput) {
  return Option.map(
    parseAsOption(courseScaffoldResultSchema, input),
    (decoded) => ({
      courseId: Option.fromNullishOr(decoded.course.id),
      lessonCount: decoded.course.lessonCount,
      lessons: decoded.lessons.map((lesson) => ({
        id: lesson.id,
        kind: lesson.kind,
        sectionTitle: lesson.sectionTitle,
        title: lesson.title,
      })),
      title: decoded.course.title,
    })
  );
}

const lessonToolInputSchema = z.object({
  lessonId: z.string().min(1),
});

export function toLessonToolInput(input: UntrustedInput) {
  return parseAsOption(lessonToolInputSchema, input);
}

export function decodeArtifactHeight(input: UntrustedInput) {
  return Option.map(
    parseAsOption(artifactHeightProbeSchema, input),
    (decoded) => decoded.height
  );
}

export function toArtifactToolEntry(input: UntrustedInput) {
  return Option.map(
    parseAsOption(artifactToolInputViewSchema, input),
    (decoded) => ({
      filename: Option.fromNullishOr(decoded.filename),
      mediaType: Option.fromNullishOr(decoded.mediaType),
      title: Option.fromNullishOr(decoded.title),
    })
  );
}

export function toInlineDataArtifact(input: UntrustedInput) {
  return Option.map(
    parseAsOption(inlineArtifactViewSchema, input),
    (decoded) => ({
      mediaType: Option.fromNullishOr(decoded.mediaType),
      title: Option.fromNullishOr(decoded.title),
    })
  );
}

export interface WebSearchResultView {
  readonly snippet: string;
  readonly title: string;
  readonly url: string;
}

export interface WebSearchToolOutputView {
  readonly blocked: boolean;
  readonly error: Option.Option<string>;
  readonly note: Option.Option<string>;
  readonly results: readonly WebSearchResultView[];
}

export interface WebReadToolOutputView {
  readonly error: Option.Option<string>;
  readonly markdown: string;
  readonly note: Option.Option<string>;
  readonly truncated: boolean;
  readonly url: Option.Option<string>;
}

export function toWebSearchToolOutput(input: UntrustedInput) {
  return Option.map(
    parseAsOption(webSearchToolOutputSchema, input),
    (decoded) => ({
      blocked: Option.getOrElse(
        Option.fromNullishOr(decoded.blocked),
        () => false
      ),
      error: Option.fromNullishOr(decoded.error),
      note: Option.fromNullishOr(decoded.note),
      results: Option.getOrElse(
        Option.fromNullishOr(decoded.results),
        () => []
      ),
    })
  );
}

export function toWebReadToolOutput(input: UntrustedInput) {
  return Option.map(
    parseAsOption(webReadToolOutputSchema, input),
    (decoded) => ({
      error: Option.fromNullishOr(decoded.error),
      markdown: Option.getOrElse(
        Option.fromNullishOr(decoded.markdown),
        () => ""
      ),
      note: Option.fromNullishOr(decoded.note),
      truncated: Option.getOrElse(
        Option.fromNullishOr(decoded.truncated),
        () => false
      ),
      url: Option.fromNullishOr(decoded.url),
    })
  );
}

/** The URL a web_read call asked for; used by the session link index. */
export function toWebReadToolUrl(input: UntrustedInput) {
  return Option.flatMap(
    parseAsOption(webReadToolInputSchema, input),
    (decoded) =>
      decoded.url === "" ? Option.none<string>() : Option.some(decoded.url)
  );
}

/** The query a web_search call asked for; used by the tool card summary. */
export function toWebSearchToolQuery(input: UntrustedInput) {
  return Option.flatMap(
    parseAsOption(webSearchToolInputSchema, input),
    (decoded) =>
      decoded.query === "" ? Option.none<string>() : Option.some(decoded.query)
  );
}

export type ArtifactCodeLanguage = "css" | "javascript" | "json";

export type ArtifactRenderPlan =
  | {
      readonly kind: "code";
      readonly language: ArtifactCodeLanguage;
      readonly mediaType: string;
    }
  | { readonly kind: "embed"; readonly mediaType: string }
  | { readonly kind: "markdown"; readonly mediaType: string }
  | { readonly kind: "plain" }
  | { readonly kind: "svg"; readonly mediaType: string };

const ARTIFACT_CODE_LANGUAGE_BY_MEDIA_TYPE: Record<
  "application/json" | "text/css" | "text/javascript",
  ArtifactCodeLanguage
> = {
  "application/json": "json",
  "text/css": "css",
  "text/javascript": "javascript",
};

const CODE_ARTIFACT_MEDIA_TYPE = Schema.Literals([
  "application/json",
  "text/css",
  "text/javascript",
]);

const toTaggedMediaPlan = (
  planKind: "embed" | "markdown" | "svg",
  mediaType: string
) =>
  Schema.Literals([mediaType]).pipe(
    Schema.decodeTo(
      Schema.Struct({ kind: Schema.tag(planKind), mediaType: Schema.String }),
      SchemaTransformation.transform({
        decode: () => ({ kind: planKind, mediaType }),
        encode: (plan: { readonly mediaType: string }) => plan.mediaType,
      })
    )
  );

const htmlEmbedArtifactPlan = toTaggedMediaPlan("embed", "text/html");
const svgArtifactPlan = toTaggedMediaPlan("svg", "image/svg+xml");
const markdownArtifactPlan = toTaggedMediaPlan("markdown", "text/markdown");

const codeArtifactPlan = CODE_ARTIFACT_MEDIA_TYPE.pipe(
  Schema.decodeTo(
    Schema.Struct({
      kind: Schema.tag("code"),
      language: Schema.Literals(["css", "javascript", "json"]),
      mediaType: CODE_ARTIFACT_MEDIA_TYPE,
    }),
    SchemaTransformation.transform({
      decode: (mediaType) => ({
        kind: "code" as const,
        language: ARTIFACT_CODE_LANGUAGE_BY_MEDIA_TYPE[mediaType],
        mediaType,
      }),
      encode: (plan) => plan.mediaType,
    })
  )
);

const ArtifactRenderPlanPayload = Schema.Union([
  codeArtifactPlan,
  htmlEmbedArtifactPlan,
  markdownArtifactPlan,
  svgArtifactPlan,
]);

const decodeArtifactRenderPlanPayload = Schema.decodeUnknownOption(
  ArtifactRenderPlanPayload
);

/**
 * Classifies a media type into the render plan the previewer dispatches on.
 * Recognized media types decode through the schema; anything else degrades
 * to the `plain` plan, which the previewer renders un-highlighted.
 */
export function toArtifactRenderPlan(mediaType: string) {
  const plan: ArtifactRenderPlan = Option.getOrElse(
    decodeArtifactRenderPlanPayload(mediaType),
    () => ({
      kind: "plain",
    })
  );

  return plan;
}

export interface StartRabbitHoleOutputView {
  readonly message: string;
  readonly sessionId: Option.Option<string>;
  readonly status: "ready" | "unavailable";
}

export function toStartRabbitHoleOutput(input: UntrustedInput) {
  return Option.map(
    parseAsOption(startRabbitHoleOutputSchema, input),
    (decoded) => ({
      message: decoded.message,
      sessionId: Option.fromNullishOr(decoded.sessionId),
      status: decoded.status,
    })
  );
}
