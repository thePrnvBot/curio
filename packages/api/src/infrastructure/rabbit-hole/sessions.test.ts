import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  endRabbitHoleSession,
  findActiveRabbitHoleForChat,
  getRabbitHoleSession,
  openRabbitHoleSession,
  purgeRabbitHoleSession,
} from "./sessions";
import type { StoredRabbitHoleSession } from "./sessions";

/** The registry hangs off globalThis, so every test cleans up what it made. */
const openedIds: string[] = [];

function open(chatId: string, userId: string): void {
  const session = openRabbitHoleSession({
    chatId,
    seedUrls: [],
    topic: null,
    userId,
  });
  openedIds.push(session.browser.id);
}

/** Same as `open`, but hands the session back for lifecycle assertions. */
function openSession(chatId: string, userId: string): StoredRabbitHoleSession {
  const session = openRabbitHoleSession({
    chatId,
    seedUrls: [],
    topic: null,
    userId,
  });
  openedIds.push(session.browser.id);
  return session;
}

afterEach(() => {
  for (const id of openedIds.splice(0)) {
    purgeRabbitHoleSession(id);
  }
});

describe("openRabbitHoleSession concurrency cap", () => {
  it("opens sessions in different chats up to the cap", () => {
    expect(() => {
      open("chat-1", "user-1");
      open("chat-2", "user-1");
    }).not.toThrow();
  });

  it("refuses a third concurrent session in another chat", () => {
    open("chat-1", "user-1");
    open("chat-2", "user-1");

    expect(() => open("chat-3", "user-1")).toThrow(/two Rabbit Holes open/iu);
  });

  it("always allows re-opening in the same chat by replacing that session", () => {
    open("chat-1", "user-1");
    open("chat-2", "user-1");

    expect(() => open("chat-1", "user-1")).not.toThrow();
  });

  it("tracks the cap per user", () => {
    open("chat-1", "user-1");
    open("chat-2", "user-1");

    expect(() => open("chat-a", "user-2")).not.toThrow();
    expect(() => open("chat-b", "user-2")).not.toThrow();
    expect(() => open("chat-c", "user-2")).toThrow(/two Rabbit Holes/iu);
  });

  it("does not count ended sessions against the cap", () => {
    open("chat-1", "user-1");
    const second = openRabbitHoleSession({
      chatId: "chat-2",
      seedUrls: [],
      topic: null,
      userId: "user-1",
    });
    openedIds.push(second.browser.id);
    endRabbitHoleSession(second.browser.id);

    expect(() => open("chat-3", "user-1")).not.toThrow();
  });
});

describe("rabbit hole session lifecycle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("freezes a digest on end and returns it unchanged on later ends", () => {
    const session = openSession("chat-1", "user-1");

    const digest = endRabbitHoleSession(session.browser.id);

    expect(digest).not.toBeNull();
    expect(digest?.stats.pages).toBe(0);
    expect(session.endedAt).not.toBeNull();
    expect(endRabbitHoleSession(session.browser.id)).toBe(digest);
  });

  it("ends the session from the watchdog once the session limit passes", () => {
    const session = openSession("chat-1", "user-1");

    vi.advanceTimersByTime(45 * 60_000);

    expect(session.digest).not.toBeNull();
    expect(findActiveRabbitHoleForChat("chat-1", "user-1")).toBeNull();
  });

  it("keeps a running session alive until the session limit", () => {
    const session = openSession("chat-1", "user-1");

    vi.advanceTimersByTime(45 * 60_000 - 1);

    expect(session.digest).toBeNull();
    expect(findActiveRabbitHoleForChat("chat-1", "user-1")?.browser.id).toBe(
      session.browser.id
    );
  });

  it("keeps an ended session retrievable until the purge window passes", () => {
    const session = openSession("chat-1", "user-1");
    endRabbitHoleSession(session.browser.id);

    vi.advanceTimersByTime(30 * 60_000 - 1);

    expect(getRabbitHoleSession(session.browser.id)).not.toBeNull();
  });

  it("purges an ended session once the purge window passes", () => {
    const session = openSession("chat-1", "user-1");
    endRabbitHoleSession(session.browser.id);

    vi.advanceTimersByTime(30 * 60_000);

    expect(getRabbitHoleSession(session.browser.id)).toBeNull();
  });

  it("replaces a chat's session when it is re-opened", () => {
    const first = openSession("chat-1", "user-1");

    const second = openSession("chat-1", "user-1");

    expect(second.browser.id).not.toBe(first.browser.id);
    expect(getRabbitHoleSession(first.browser.id)).toBeNull();
    expect(findActiveRabbitHoleForChat("chat-1", "user-1")?.browser.id).toBe(
      second.browser.id
    );
    // The replaced session's browser was closed, not just forgotten.
    expect(first.browser.getState().status).toBe("ended");
  });

  it("scopes lookups to the owning user", () => {
    const session = openSession("chat-1", "user-1");

    expect(getRabbitHoleSession(session.browser.id)).toBe(session);
    expect(getRabbitHoleSession(session.browser.id, "user-1")).toBe(session);
    expect(getRabbitHoleSession(session.browser.id, "user-2")).toBeNull();
    expect(getRabbitHoleSession("rh_missing")).toBeNull();
  });

  it("shares one registry across module instances", async () => {
    vi.resetModules();
    const firstModule = await import("./sessions");
    const session = firstModule.openRabbitHoleSession({
      chatId: "chat-mod",
      seedUrls: [],
      topic: null,
      userId: "user-mod",
    });
    openedIds.push(session.browser.id);

    vi.resetModules();
    const secondModule = await import("./sessions");

    expect(
      secondModule.getRabbitHoleSession(session.browser.id, "user-mod")
    ).toBe(session);
  });
});
