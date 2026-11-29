import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { LessonVideoLookupFailed } from "./lesson-video-search";
import {
  createVideoTools,
  FIND_VIDEO_TOOL_NAME,
  VERIFY_VIDEO_TOOL_NAME,
} from "./video-tools";

// The tool layer maps verification failures into model-visible payloads; the
// research effects themselves are stubbed so every branch is reachable.
const mocks = vi.hoisted(() => ({
  searchLessonVideosEffect: vi.fn(),
  verifyLessonVideoEffect: vi.fn(),
}));

vi.mock("./lesson-video-search", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    searchLessonVideosEffect: mocks.searchLessonVideosEffect,
    verifyLessonVideoEffect: mocks.verifyLessonVideoEffect,
  };
});

interface ExecutableTool {
  readonly execute: (input: Record<string, unknown>) => Promise<unknown>;
}

function toolExecute(
  tools: ReturnType<typeof createVideoTools>,
  name: string
): (input: Record<string, unknown>) => Promise<unknown> {
  const tool = tools[name] as unknown as ExecutableTool;
  expect(tool?.execute).toBeTypeOf("function");
  return tool.execute;
}

function lessonVideo(overrides: { readonly description?: string | null }): {
  readonly channel: string;
  readonly description: string | null;
  readonly durationSeconds: number | null;
  readonly publishedAt: string | null;
  readonly title: string;
  readonly videoUrl: string;
  readonly views: number | null;
} {
  return {
    channel: "Acme Dev",
    description: overrides.description ?? null,
    durationSeconds: 615,
    publishedAt: "2022-05-01",
    title: "React Hooks deep dive",
    videoUrl: "https://www.youtube.com/watch?v=abcdef",
    views: 1_200_000,
  };
}

describe("createVideoTools", () => {
  it("returns both tools in the set", () => {
    const tools = createVideoTools();
    expect(tools).toHaveProperty(FIND_VIDEO_TOOL_NAME);
    expect(tools).toHaveProperty(VERIFY_VIDEO_TOOL_NAME);
  });

  describe("find_video", () => {
    it("maps every verified video with its provenance fields", async () => {
      mocks.searchLessonVideosEffect.mockReturnValue(
        Effect.succeed([
          lessonVideo({ description: "x".repeat(600) }),
          lessonVideo({ description: null }),
        ])
      );
      const findVideo = toolExecute(createVideoTools(), FIND_VIDEO_TOOL_NAME);

      await expect(findVideo({ query: "react hooks" })).resolves.toEqual({
        results: [
          {
            channel: "Acme Dev",
            description: "x".repeat(500),
            durationSeconds: 615,
            publishedAt: "2022-05-01",
            title: "React Hooks deep dive",
            url: "https://www.youtube.com/watch?v=abcdef",
            views: 1_200_000,
          },
          {
            channel: "Acme Dev",
            description: null,
            durationSeconds: 615,
            publishedAt: "2022-05-01",
            title: "React Hooks deep dive",
            url: "https://www.youtube.com/watch?v=abcdef",
            views: 1_200_000,
          },
        ],
      });
    });

    it("answers an empty result set when research finds nothing", async () => {
      mocks.searchLessonVideosEffect.mockReturnValue(Effect.succeed([]));
      const findVideo = toolExecute(createVideoTools(), FIND_VIDEO_TOOL_NAME);

      await expect(findVideo({ query: "obscure topic" })).resolves.toEqual({
        results: [],
      });
    });
  });

  describe("verify_video", () => {
    it("returns the single verified video's payload", async () => {
      mocks.verifyLessonVideoEffect.mockReturnValue(
        Effect.succeed(lessonVideo({ description: "A hands-on walkthrough." }))
      );
      const verifyVideo = toolExecute(
        createVideoTools(),
        VERIFY_VIDEO_TOOL_NAME
      );

      await expect(
        verifyVideo({ url: "https://www.youtube.com/watch?v=abcdef" })
      ).resolves.toEqual({
        channel: "Acme Dev",
        description: "A hands-on walkthrough.",
        durationSeconds: 615,
        publishedAt: "2022-05-01",
        title: "React Hooks deep dive",
        url: "https://www.youtube.com/watch?v=abcdef",
        views: 1_200_000,
      });
    });

    it("maps a verification failure to a payload instead of throwing", async () => {
      mocks.verifyLessonVideoEffect.mockReturnValue(
        Effect.fail(
          new LessonVideoLookupFailed({
            cause: "Not a YouTube video URL",
            url: "https://example.com/watch?v=abcdef",
          })
        )
      );
      const verifyVideo = toolExecute(
        createVideoTools(),
        VERIFY_VIDEO_TOOL_NAME
      );

      await expect(
        verifyVideo({ url: "https://example.com/watch?v=abcdef" })
      ).resolves.toEqual({
        error:
          "Video verification failed for https://example.com/watch?v=abcdef: Not a YouTube video URL",
      });
    });
  });
});
