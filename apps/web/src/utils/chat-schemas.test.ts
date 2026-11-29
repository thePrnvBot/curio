import { Option } from "effect";
import { describe, expect, it } from "vitest";

import {
  toArtifactData,
  toArtifactRenderPlan,
  toCourseCreatedData,
  toWebSearchToolQuery,
} from "./chat-schemas";

describe("toArtifactData", () => {
  it("keeps a published artifact with an explicit media type", () => {
    const decoded = toArtifactData({
      content: "<h1>Hi</h1>",
      mediaType: "text/html",
      title: "Page",
    });
    expect(Option.isSome(decoded)).toBe(true);
    if (Option.isSome(decoded)) {
      expect(decoded.value.mediaType).toBe("text/html");
      expect(Option.getOrNull(decoded.value.title)).toBe("Page");
    }
  });

  it("infers the media type from a tool input filename", () => {
    const decoded = toArtifactData({
      content: "# Notes",
      filename: "notes.md",
    });
    expect(Option.isSome(decoded)).toBe(true);
    if (Option.isSome(decoded)) {
      expect(decoded.value.mediaType).toBe("text/markdown");
    }
  });

  it("falls back to plain text for unknown or missing hints", () => {
    const decoded = toArtifactData({ content: "hello", filename: "notes.xyz" });
    expect(Option.isSome(decoded)).toBe(true);
    if (Option.isSome(decoded)) {
      expect(decoded.value.mediaType).toBe("text/plain");
    }
  });

  it("rejects payloads without content", () => {
    expect(Option.isNone(toArtifactData({ title: "Only a title" }))).toBe(true);
  });
});

describe("toCourseCreatedData", () => {
  it("decodes the scaffolded course with its id", () => {
    const decoded = toCourseCreatedData({
      course: { id: "course-1", lessonCount: 3, title: "Waves" },
      lessons: [],
    });
    expect(Option.isSome(decoded)).toBe(true);
    if (Option.isSome(decoded)) {
      expect(Option.getOrNull(decoded.value.courseId)).toBe("course-1");
      expect(decoded.value.title).toBe("Waves");
      expect(decoded.value.lessonCount).toBe(3);
    }
  });

  it("keeps transcripts from before the course id existed readable", () => {
    const decoded = toCourseCreatedData({
      course: { lessonCount: 3, title: "Waves" },
      lessons: [],
    });
    expect(Option.isSome(decoded)).toBe(true);
    if (Option.isSome(decoded)) {
      expect(Option.isNone(decoded.value.courseId)).toBe(true);
    }
  });
});

describe("toWebSearchToolQuery", () => {
  it("reads the query from a web_search call input", () => {
    expect(Option.getOrNull(toWebSearchToolQuery({ query: "curio" }))).toBe(
      "curio"
    );
  });

  it("rejects blank queries and malformed inputs", () => {
    expect(Option.isNone(toWebSearchToolQuery({ query: "" }))).toBe(true);
    expect(Option.isNone(toWebSearchToolQuery({}))).toBe(true);
    expect(Option.isNone(toWebSearchToolQuery("curio"))).toBe(true);
  });
});

describe("toArtifactRenderPlan", () => {
  it("classifies known media types", () => {
    expect(toArtifactRenderPlan("text/html").kind).toBe("embed");
    expect(toArtifactRenderPlan("image/svg+xml").kind).toBe("svg");
    expect(toArtifactRenderPlan("text/markdown").kind).toBe("markdown");
    expect(toArtifactRenderPlan("application/json").kind).toBe("code");
  });

  it("degrades unknown media types to plain", () => {
    expect(toArtifactRenderPlan("application/pdf")).toEqual({ kind: "plain" });
  });
});
