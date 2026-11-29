import { describe, expect, it } from "vitest";

import {
  toBadgeRecord,
  toCourseSummary,
  toLessonSummary,
} from "./drizzle-course-store";

const summaryRow = {
  completedAt: null,
  hasContent: false,
  id: "lesson-1",
  kind: "cards",
  position: 1,
  title: "Welcome",
};

describe("toLessonSummary", () => {
  it("uses the projected hasContent flag", () => {
    expect(toLessonSummary(summaryRow).hasContent).toBe(false);
    expect(
      toLessonSummary({ ...summaryRow, hasContent: true }).hasContent
    ).toBe(true);
  });

  it("derives completion from completedAt", () => {
    expect(toLessonSummary(summaryRow).completed).toBe(false);
    expect(
      toLessonSummary({
        ...summaryRow,
        completedAt: new Date("2026-11-09T00:00:00.000Z"),
      }).completed
    ).toBe(true);
  });

  it("normalizes legacy kinds", () => {
    expect(toLessonSummary({ ...summaryRow, kind: "quiz" }).kind).toBe("cards");
  });

  it("clamps non-positive positions", () => {
    expect(toLessonSummary({ ...summaryRow, position: 0 }).position).toBe(1);
  });
});

describe("toCourseSummary", () => {
  const courseRow = {
    completedLessonCount: 2,
    createdAt: new Date("2026-11-01T00:00:00.000Z"),
    description: "Everyday version control",
    id: "course-1",
    lessonCount: 5,
    status: "active",
    title: "Learn Git",
    updatedAt: new Date("2026-11-05T00:00:00.000Z"),
  };

  it("maps a course row onto its summary shape", () => {
    expect(toCourseSummary(courseRow)).toEqual({
      completedLessonCount: 2,
      createdAt: "2026-11-01T00:00:00.000Z",
      description: "Everyday version control",
      id: "course-1",
      lessonCount: 5,
      status: "active",
      title: "Learn Git",
      updatedAt: "2026-11-05T00:00:00.000Z",
    });
  });

  it("normalizes unknown statuses to active and passes completed through", () => {
    expect(toCourseSummary({ ...courseRow, status: "archived" }).status).toBe(
      "active"
    );
    expect(toCourseSummary({ ...courseRow, status: "completed" }).status).toBe(
      "completed"
    );
  });
});

describe("toBadgeRecord", () => {
  it("maps a badge row onto its record shape, keeping a null course link", () => {
    expect(
      toBadgeRecord({
        courseId: null,
        earnedAt: new Date("2026-11-05T00:00:00.000Z"),
        id: "badge-1",
        label: "Learn Git",
      })
    ).toEqual({
      courseId: null,
      earnedAt: "2026-11-05T00:00:00.000Z",
      id: "badge-1",
      label: "Learn Git",
    });
  });
});
