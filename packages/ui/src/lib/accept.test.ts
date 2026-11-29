import { describe, expect, it } from "vitest";

import { fileMatchesAccept } from "./accept";

const file = (name: string, type = "") => ({ name, type });

describe("fileMatchesAccept", () => {
  it("accepts everything when no pattern is given", () => {
    expect(fileMatchesAccept(file("anything.zip", "application/zip"), "")).toBe(
      true
    );
    expect(fileMatchesAccept(file("anything.zip"), undefined)).toBe(true);
  });

  it("matches MIME prefixes and exact MIME types", () => {
    expect(fileMatchesAccept(file("photo.png", "image/png"), "image/*")).toBe(
      true
    );
    expect(
      fileMatchesAccept(
        file("report.pdf", "application/pdf"),
        "application/pdf"
      )
    ).toBe(true);
    expect(fileMatchesAccept(file("notes.txt", "text/plain"), "text/*")).toBe(
      true
    );
    expect(fileMatchesAccept(file("photo.png", "image/png"), "text/*")).toBe(
      false
    );
  });

  it("matches extensions when the browser reports no media type", () => {
    expect(fileMatchesAccept(file("main.ts"), ".ts,.tsx")).toBe(true);
    expect(fileMatchesAccept(file("app.tsx"), ".ts,.tsx")).toBe(true);
    expect(fileMatchesAccept(file("main.rs"), ".ts,.tsx")).toBe(false);
  });

  it("matches extensionless filenames", () => {
    expect(fileMatchesAccept(file("Dockerfile"), "Dockerfile,Makefile")).toBe(
      true
    );
    expect(fileMatchesAccept(file("dockerfile"), "Dockerfile")).toBe(true);
    expect(fileMatchesAccept(file("Makefile.am"), "Dockerfile")).toBe(false);
  });

  it("matches dotfiles by exact name, not by suffix", () => {
    expect(fileMatchesAccept(file(".gitignore"), ".gitignore,.env")).toBe(true);
    expect(fileMatchesAccept(file("gitignore"), ".gitignore")).toBe(false);
  });

  it("is case-insensitive on both sides", () => {
    expect(fileMatchesAccept(file("Main.TS"), ".ts")).toBe(true);
    expect(fileMatchesAccept(file("photo.PNG", "IMAGE/PNG"), "image/png")).toBe(
      true
    );
  });
});
