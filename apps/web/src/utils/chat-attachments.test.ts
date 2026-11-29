import { describe, expect, it } from "vitest";

import {
  CHAT_ATTACHMENT_ACCEPT,
  describeUnsupportedAttachment,
  isSupportedChatAttachment,
  isTextChatAttachment,
  MAX_CHAT_ATTACHMENT_BYTES,
  normalizeChatAttachmentMediaType,
  withNormalizedChatAttachmentMediaTypes,
} from "./chat-attachments";

describe("chat attachment policy", () => {
  it("accepts images and text documents", () => {
    expect(isSupportedChatAttachment("image/png")).toBe(true);
    expect(isSupportedChatAttachment("image/webp")).toBe(true);
    expect(isSupportedChatAttachment("application/pdf")).toBe(true);
    expect(isSupportedChatAttachment("text/markdown")).toBe(true);
    expect(isSupportedChatAttachment("text/x-python")).toBe(true);
    expect(isSupportedChatAttachment("application/json")).toBe(true);
  });

  it("rejects video, audio and arbitrary binaries", () => {
    expect(isSupportedChatAttachment("video/mp4")).toBe(false);
    expect(isSupportedChatAttachment("audio/mpeg")).toBe(false);
    expect(isSupportedChatAttachment("application/zip")).toBe(false);
    expect(isSupportedChatAttachment("")).toBe(false);
  });

  it("explains video and audio rejections", () => {
    expect(
      describeUnsupportedAttachment({
        filename: "lesson.mp4",
        mediaType: "video/mp4",
      })
    ).toContain("video");
    expect(
      describeUnsupportedAttachment({
        filename: "lesson.mp3",
        mediaType: "audio/mpeg",
      })
    ).toContain("audio");
  });

  it("keeps the upload cap at 8 MiB", () => {
    expect(MAX_CHAT_ATTACHMENT_BYTES).toBe(8 * 1024 * 1024);
  });

  it("offers code and text files in the picker", () => {
    expect(CHAT_ATTACHMENT_ACCEPT).toContain("image/*");
    expect(CHAT_ATTACHMENT_ACCEPT).toContain("application/pdf");
    expect(CHAT_ATTACHMENT_ACCEPT).toContain(".ts");
    expect(CHAT_ATTACHMENT_ACCEPT).toContain(".md");
    expect(CHAT_ATTACHMENT_ACCEPT).toContain("dockerfile");
  });
});

describe("isTextChatAttachment", () => {
  it("recognizes common source and data files", () => {
    expect(isTextChatAttachment("main.ts")).toBe(true);
    expect(isTextChatAttachment("App.tsx")).toBe(true);
    expect(isTextChatAttachment("train.py")).toBe(true);
    expect(isTextChatAttachment("lib.rs")).toBe(true);
    expect(isTextChatAttachment("notes.md")).toBe(true);
    expect(isTextChatAttachment("data.csv")).toBe(true);
    expect(isTextChatAttachment("config.yaml")).toBe(true);
    expect(isTextChatAttachment("query.sql")).toBe(true);
    expect(isTextChatAttachment("src/components/chat.ts")).toBe(true);
    expect(isTextChatAttachment("C:\\code\\main.go")).toBe(true);
  });

  it("recognizes extensionless text files", () => {
    expect(isTextChatAttachment("Dockerfile")).toBe(true);
    expect(isTextChatAttachment("Makefile")).toBe(true);
    expect(isTextChatAttachment(".gitignore")).toBe(true);
    expect(isTextChatAttachment(".env")).toBe(true);
    expect(isTextChatAttachment(".env.local")).toBe(true);
  });

  it("leaves binaries and unknown extensions alone", () => {
    expect(isTextChatAttachment("photo.png")).toBe(false);
    expect(isTextChatAttachment("archive.zip")).toBe(false);
    expect(isTextChatAttachment("deck.pptx")).toBe(false);
    expect(isTextChatAttachment("")).toBe(false);
    expect(isTextChatAttachment(".")).toBe(false);
  });
});

describe("normalizeChatAttachmentMediaType", () => {
  it("keeps a media type the provider already accepts", () => {
    expect(
      normalizeChatAttachmentMediaType({
        filename: "photo.png",
        mediaType: "image/png",
      })
    ).toBe("image/png");
    expect(
      normalizeChatAttachmentMediaType({
        filename: "paper.pdf",
        mediaType: "application/pdf",
      })
    ).toBe("application/pdf");
  });

  it("types an untyped code file as plain text", () => {
    expect(
      normalizeChatAttachmentMediaType({ filename: "main.ts", mediaType: "" })
    ).toBe("text/plain");
    expect(
      normalizeChatAttachmentMediaType({
        filename: "App.tsx",
        mediaType: "application/octet-stream",
      })
    ).toBe("text/plain");
  });

  it("never reclassifies a binary as text", () => {
    expect(
      normalizeChatAttachmentMediaType({
        filename: "archive.zip",
        mediaType: "application/octet-stream",
      })
    ).toBe("application/octet-stream");
    expect(
      normalizeChatAttachmentMediaType({
        filename: "photo.png",
        mediaType: "",
      })
    ).toBe("");
  });

  it("handles a file with no name and no type", () => {
    expect(normalizeChatAttachmentMediaType({})).toBe("");
  });

  it("normalizes every staged file part", () => {
    const files = [
      { filename: "main.ts", mediaType: "", url: "data:text/plain;base64,..." },
      {
        filename: "shot.png",
        mediaType: "image/png",
        url: "data:image/png...",
      },
    ];

    expect(withNormalizedChatAttachmentMediaTypes(files)).toEqual([
      {
        filename: "main.ts",
        mediaType: "text/plain",
        url: "data:text/plain;base64,...",
      },
      {
        filename: "shot.png",
        mediaType: "image/png",
        url: "data:image/png...",
      },
    ]);
  });
});
