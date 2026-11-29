import type { LessonContent } from "@curio/api/domain/course";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LessonContentView } from "./lesson-content-views";
import type { LessonEmptyState } from "./lesson-content-views";

const LONG_OPTION =
  "The number of Durable Objects a single container can host across every region and every deployment, out of the documented total of 28";

const RECAP_CONTENT: LessonContent = {
  kind: "recap",
  questions: [
    {
      answerIndex: 2,
      explanation:
        "The epoch fences off stale owners, so only the current owner's writes commit.",
      options: [
        "It routes requests to the fastest replica",
        LONG_OPTION,
        "It fences off stale owners, so only the current owner's writes commit",
        "It decides which node has the most free memory",
      ],
      prompt:
        "In the placement pseudocode, what does the epoch actually prevent when two nodes believe they own the same Durable Object?",
    },
  ],
};

function renderRecap(content: LessonContent = RECAP_CONTENT) {
  return render(
    <LessonContentView
      lesson={{
        completed: false,
        content,
        id: "lesson-recap",
        kind: "recap",
        position: 1,
        title: "Recap",
      }}
    />
  );
}

function renderEmptyLesson(emptyState: LessonEmptyState) {
  return render(
    <LessonContentView
      emptyState={emptyState}
      lesson={{
        completed: false,
        content: null,
        id: "lesson-empty",
        kind: "cards",
        position: 2,
        title: "Empty lesson",
      }}
    />
  );
}

describe("lesson empty states", () => {
  it("says the Director is still writing while the lesson generates", () => {
    renderEmptyLesson({ reason: "generating" });

    expect(
      screen.getByText("The Director is still writing this lesson")
    ).toBeInTheDocument();
    expect(
      screen.getByText(/It will appear here as it lands/u)
    ).toBeInTheDocument();
  });

  it("offers a retry when queueing the generation failed", () => {
    const onRetryGeneration = vi.fn();
    renderEmptyLesson({ onRetryGeneration, reason: "queue-failed" });

    fireEvent.click(screen.getByRole("button", { name: "Try queueing again" }));

    expect(onRetryGeneration).toHaveBeenCalledTimes(1);
  });

  it("offers a refresh when polling has stopped", () => {
    const onRefresh = vi.fn();
    renderEmptyLesson({ onRefresh, reason: "stalled" });

    expect(
      screen.getByText("Still generating — check back or refresh")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh now" }));

    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("keeps the rebuild suggestion for a genuine legacy lesson", () => {
    renderEmptyLesson({ reason: "legacy" });

    expect(
      screen.getByText(/created before the full course pages shipped/u)
    ).toBeInTheDocument();
    expect(screen.queryByText(/still writing this lesson/iu)).toBeNull();
  });
});

describe("recap exercise options", () => {
  it("renders long option text in full", () => {
    renderRecap();

    expect(screen.getByText(LONG_OPTION)).toBeInTheDocument();
  });

  it("lays every option out as a full-width row", () => {
    renderRecap();

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(4);

    for (const radio of radios) {
      const label = radio.closest("label");
      expect(label).toHaveClass("flex", "w-full", "min-w-0");
    }
  });

  it("wraps long words inside an option instead of overflowing", () => {
    renderRecap();

    expect(screen.getByText(LONG_OPTION)).toHaveClass(
      "min-w-0",
      "flex-1",
      "wrap-anywhere"
    );
  });

  it("still grades a question with long options", () => {
    renderRecap();

    fireEvent.click(
      screen.getByText(
        "It fences off stale owners, so only the current owner's writes commit"
      )
    );
    fireEvent.click(screen.getByRole("button", { name: "Check answers" }));

    expect(
      screen.getByText("All correct - move on when ready.")
    ).toBeInTheDocument();
    expect(screen.getByText("correct")).toBeInTheDocument();
  });

  it("moves focus to the score summary after checking answers", () => {
    renderRecap();

    fireEvent.click(
      screen.getByText(
        "It fences off stale owners, so only the current owner's writes commit"
      )
    );
    fireEvent.click(screen.getByRole("button", { name: "Check answers" }));

    // The radios become disabled on check, which would otherwise drop
    // focus to <body>; the summary owns it instead.
    expect(screen.getByRole("status")).toHaveFocus();
  });
});
