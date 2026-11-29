import { describe, expect, it } from "vitest";

import {
  decodeRunStatus,
  isUniqueViolation,
  rowToRunRecord,
} from "./drizzle-chat-run-store";

/** Postgres-shaped unique violation, as the raw driver reports it. */
function pgUniqueViolation(): Error {
  const error = new Error(
    'duplicate key value violates unique constraint "chat_run_chunk_run_id_seq_key"'
  );
  return Object.assign(error, { code: "23505" });
}

describe("isUniqueViolation", () => {
  it("recognizes a driver-reported unique violation", () => {
    expect(isUniqueViolation(pgUniqueViolation())).toBe(true);
  });

  it("recognizes a violation wrapped in a cause chain", () => {
    const wrapped = new Error("query failed");
    wrapped.cause = pgUniqueViolation();

    expect(isUniqueViolation(wrapped)).toBe(true);
  });

  it("recognizes a violation nested a few causes deep", () => {
    const outer = new Error("transaction aborted");
    const middle = new Error("statement failed");
    middle.cause = pgUniqueViolation();
    outer.cause = middle;

    expect(isUniqueViolation(outer)).toBe(true);
  });

  it("does not match other SQLSTATE codes or plain errors", () => {
    const foreignKey = Object.assign(new Error("violates foreign key"), {
      code: "23503",
    });
    expect(isUniqueViolation(foreignKey)).toBe(false);
    expect(isUniqueViolation(new Error("duplicate key value"))).toBe(false);
  });

  it("does not walk into arbitrary cause chains", () => {
    const deep: { cause?: unknown } = {};
    let current: { cause?: unknown } = deep;
    for (let i = 0; i < 12; i += 1) {
      current.cause = {};
      current = current.cause as { cause?: unknown };
    }
    current.cause = pgUniqueViolation();

    // The violation sits beyond the walk limit: refuse instead of chasing.
    expect(isUniqueViolation(deep)).toBe(false);
  });

  it("handles non-object causes", () => {
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation("23505")).toBe(false);
    expect(isUniqueViolation({ code: "23505" })).toBe(true);
  });
});

describe("decodeRunStatus", () => {
  it("passes every contracted status through", () => {
    for (const status of ["running", "done", "stopped", "error", "crashed"]) {
      expect(decodeRunStatus(status)).toBe(status);
    }
  });

  it("degrades an out-of-contract status to error", () => {
    expect(decodeRunStatus("pending")).toBe("error");
    expect(decodeRunStatus("RUNNING")).toBe("error");
    expect(decodeRunStatus("")).toBe("error");
  });
});

describe("rowToRunRecord", () => {
  const createdAt = new Date("2026-11-01T10:00:00.000Z");
  const updatedAt = new Date("2026-11-01T10:05:00.000Z");

  it("maps a run row onto its record shape", () => {
    expect(
      rowToRunRecord({
        chatId: "chat-1",
        createdAt,
        id: "run-1",
        status: "running",
        updatedAt,
      })
    ).toEqual({
      chatId: "chat-1",
      createdAt: "2026-11-01T10:00:00.000Z",
      id: "run-1",
      status: "running",
      updatedAt: "2026-11-01T10:05:00.000Z",
    });
  });

  it("degrades an out-of-contract row status to error", () => {
    expect(
      rowToRunRecord({
        chatId: "chat-1",
        createdAt,
        id: "run-1",
        status: "interrupted",
        updatedAt,
      }).status
    ).toBe("error");
  });
});
