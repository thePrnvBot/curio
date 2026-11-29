import type { LanguageModel } from "ai";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { LessonGenerationBrief } from "../domain/lesson-generation";
import { LessonGenerationFailed } from "../domain/lesson-generation";
import { ModelCredentialRequired } from "../domain/model-settings";
import { CURIO_BASELINE_STYLE } from "./curio-baseline-style";
import {
  createGenerateTextLessonContent,
  lessonGeneratorInstructions,
  renderPrompt,
} from "./generate-text-lesson-generator";
import type { LessonVideo } from "./lesson-video-search";

const aiMocks = vi.hoisted(() => ({
  generateText: vi.fn(),
}));

vi.mock("ai", () => ({
  Output: { object: (config: unknown) => config },
  generateText: aiMocks.generateText,
}));

const ANIMATION_BRIEF: LessonGenerationBrief = {
  courseDescription: "Everyday physics with hands-on tools.",
  courseTitle: "Physics at home",
  outlineLines: [
    '1. [Swings] video: "Pendulums"',
    '2. [Waves] animation: "Making waves"',
  ],
  previousLessonTitle: null,
  targetKind: "animation",
  targetTitle: "Making waves",
};

/** Long enough that the 600-character cap has to trim it. */
const VIDEO_DESCRIPTION = `A tour of wave motion. ${"detail ".repeat(120)}`;

const VIDEO_BRIEF: LessonGenerationBrief = {
  ...ANIMATION_BRIEF,
  targetKind: "video",
  targetTitle: "Pendulums",
};

const VERIFIED_VIDEO: LessonVideo = {
  channel: "Physics Workshop",
  description: VIDEO_DESCRIPTION,
  durationSeconds: 512,
  publishedAt: "2025-03-04",
  title: "Waves, explained",
  videoUrl: "https://www.youtube.com/watch?v=wav3s",
  views: 250_000,
};

const FAKE_MODEL = { modelId: "test-model" } as unknown as LanguageModel;

interface LessonRunOptions {
  readonly findVerifiedVideo?: (
    query: string
  ) => Effect.Effect<LessonVideo | null>;
  readonly resolveChatModel?: Effect.Effect<
    LanguageModel,
    ModelCredentialRequired
  >;
}

function runLesson(
  brief: LessonGenerationBrief,
  options: LessonRunOptions = {}
) {
  const generator = createGenerateTextLessonContent({
    findVerifiedVideo:
      options.findVerifiedVideo ?? (() => Effect.succeed(null)),
    resolveChatModel: options.resolveChatModel ?? Effect.succeed(FAKE_MODEL),
  });
  return Effect.runPromise(Effect.result(generator(brief)));
}

beforeEach(() => {
  aiMocks.generateText.mockReset();
});

describe("lessonGeneratorInstructions", () => {
  it("embeds the full baseline stylesheet only for the animation kind", () => {
    expect(lessonGeneratorInstructions("animation")).toContain(
      CURIO_BASELINE_STYLE
    );

    for (const kind of [
      "video",
      "cards",
      "recap",
      "guided-explanation",
    ] as const) {
      const instructions = lessonGeneratorInstructions(kind);
      expect(instructions).not.toContain(CURIO_BASELINE_STYLE);
      expect(instructions).not.toContain("data-curio-baseline");
      // The shared kind contract survives the split for every kind.
      expect(instructions).toContain("Kind contracts:");
      expect(instructions).toContain(
        "The content must read as finished teaching material"
      );
    }
  });

  it("saves the four non-animation kinds the whole stylesheet payload", () => {
    const animation = lessonGeneratorInstructions("animation");
    const video = lessonGeneratorInstructions("video");

    expect(animation.length - video.length).toBeGreaterThan(
      CURIO_BASELINE_STYLE.length
    );
  });
});

describe("renderPrompt", () => {
  it("frames the course, outline and target lesson", () => {
    const prompt = renderPrompt(ANIMATION_BRIEF, null);

    expect(prompt).toContain("Course: Physics at home");
    expect(prompt).toContain("Everyday physics with hands-on tools.");
    expect(prompt).toContain('1. [Swings] video: "Pendulums"');
    expect(prompt).toContain('Title: "Making waves"');
    expect(prompt).toContain("Kind: animation");
    expect(prompt).toContain("It is the first lesson of the course.");
  });

  it("keeps continuity with the previous lesson", () => {
    const prompt = renderPrompt(
      { ...ANIMATION_BRIEF, previousLessonTitle: "Pendulums" },
      null
    );

    expect(prompt).toContain('It directly follows "Pendulums"');
    expect(prompt).not.toContain("It is the first lesson of the course.");
  });

  it("pins the verified video and caps its description at 600 characters", () => {
    const prompt = renderPrompt(VIDEO_BRIEF, VERIFIED_VIDEO);

    expect(prompt).toContain(
      "Verified video for this lesson (already checked for popularity and topical fit):"
    );
    expect(prompt).toContain("- Title: Waves, explained");
    expect(prompt).toContain("- Channel: Physics Workshop");
    expect(prompt).toContain("- Views: 250000");
    expect(prompt).toContain("- URL: https://www.youtube.com/watch?v=wav3s");
    expect(prompt).toContain(
      "Set videoUrl to exactly this URL and keep the prose consistent with what this video teaches."
    );
    expect(prompt).toContain(VIDEO_DESCRIPTION.slice(0, 600));
    expect(prompt).not.toContain(VIDEO_DESCRIPTION);
  });

  it("tells video lessons to omit videoUrl when nothing could be verified", () => {
    const prompt = renderPrompt(VIDEO_BRIEF, null);

    expect(prompt).toContain(
      "No video could be verified for this lesson. Do not invent a URL; omit videoUrl."
    );
  });

  it("adds no video section to non-video lessons", () => {
    // The generator only researches videos for the video kind, so every
    // other kind reaches the prompt without one.
    const prompt = renderPrompt(ANIMATION_BRIEF, null);

    expect(prompt).not.toContain("Verified video for this lesson");
    expect(prompt).not.toContain("No video could be verified");
  });
});

describe("createGenerateTextLessonContent", () => {
  it("sends the baseline stylesheet only when the lesson kind is animation", async () => {
    aiMocks.generateText.mockResolvedValue({
      output: {
        body: "Watch the swing settle.",
        html: "<!doctype html><html><body></body></html>",
        kind: "animation",
      },
    });
    await runLesson(ANIMATION_BRIEF);

    const animationCall = aiMocks.generateText.mock.calls[0]?.[0];
    expect(animationCall.instructions).toContain(CURIO_BASELINE_STYLE);
    expect(animationCall.prompt).toContain("Course: Physics at home");

    aiMocks.generateText.mockReset();
    aiMocks.generateText.mockResolvedValue({
      output: { body: "Read the swing notes.", kind: "video" },
    });
    await runLesson(VIDEO_BRIEF);

    const videoCall = aiMocks.generateText.mock.calls[0]?.[0];
    expect(videoCall.instructions).not.toContain("data-curio-baseline");
  });

  it("returns a matching payload unchanged", async () => {
    const payload = {
      body: "Watch the swing settle.",
      html: "<!doctype html><html><body></body></html>",
      kind: "animation",
    };
    aiMocks.generateText.mockResolvedValue({ output: payload });

    const outcome = await runLesson(ANIMATION_BRIEF);

    expect(outcome._tag).toBe("Success");
    if (outcome._tag === "Success") {
      expect(outcome.success).toEqual(payload);
    }
  });

  it("fails when the generated kind does not match the lesson kind", async () => {
    aiMocks.generateText.mockResolvedValue({
      output: { kind: "cards", cards: [{ body: "b", title: "t" }] },
    });

    const outcome = await runLesson(VIDEO_BRIEF);

    expect(outcome._tag).toBe("Failure");
    if (outcome._tag === "Failure") {
      expect(outcome.failure).toBeInstanceOf(LessonGenerationFailed);
      expect(outcome.failure.message).toContain(
        'generated kind "cards" does not match the lesson kind "video"'
      );
    }
  });

  it("replaces the model's video URL with the verified one", async () => {
    aiMocks.generateText.mockResolvedValue({
      output: {
        body: "Watch the pendulum swing.",
        kind: "video",
        videoUrl: "https://www.youtube.com/watch?v=invented",
      },
    });

    const outcome = await runLesson(VIDEO_BRIEF, {
      findVerifiedVideo: () => Effect.succeed(VERIFIED_VIDEO),
    });

    expect(outcome._tag).toBe("Success");
    if (outcome._tag === "Success") {
      expect(outcome.success).toEqual({
        body: "Watch the pendulum swing.",
        kind: "video",
        videoUrl: "https://www.youtube.com/watch?v=wav3s",
      });
    }
  });

  it("drops the model's invented URL when no video could be verified", async () => {
    aiMocks.generateText.mockResolvedValue({
      output: {
        body: "Read the swing notes.",
        kind: "video",
        videoUrl: "https://www.youtube.com/watch?v=invented",
      },
    });

    const outcome = await runLesson(VIDEO_BRIEF);

    expect(outcome._tag).toBe("Success");
    if (outcome._tag === "Success") {
      expect(outcome.success).toEqual({
        body: "Read the swing notes.",
        kind: "video",
      });
    }
  });

  it("researches a video only for the video kind", async () => {
    aiMocks.generateText.mockResolvedValue({
      output: {
        body: "Watch the swing settle.",
        html: "<!doctype html><html><body></body></html>",
        kind: "animation",
      },
    });
    const findVerifiedVideo = vi.fn(() => Effect.succeed(null));

    await runLesson(ANIMATION_BRIEF, { findVerifiedVideo });

    expect(findVerifiedVideo).not.toHaveBeenCalled();
  });

  it("maps a missing model credential to a generation failure", async () => {
    const outcome = await runLesson(ANIMATION_BRIEF, {
      resolveChatModel: Effect.fail(
        new ModelCredentialRequired({
          baseUrl: "https://gateway.example.com/v1",
          provider: "openai-compatible",
        })
      ),
    });

    expect(outcome._tag).toBe("Failure");
    if (outcome._tag === "Failure") {
      expect(outcome.failure).toBeInstanceOf(LessonGenerationFailed);
      expect(outcome.failure.message).toContain(
        "A personal API key is required"
      );
    }
    expect(aiMocks.generateText).not.toHaveBeenCalled();
  });
});
