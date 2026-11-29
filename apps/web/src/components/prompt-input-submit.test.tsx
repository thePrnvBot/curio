import {
  PromptInputProvider,
  PromptInputSubmit,
} from "@curio/ui/components/ai-elements/prompt-input";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

function renderSubmit(status: "ready" | "streaming", onStop?: () => void) {
  let submitted = false;
  const stopSpy = onStop ?? vi.fn();
  render(
    <PromptInputProvider>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submitted = true;
        }}
      >
        <PromptInputSubmit status={status} onStop={stopSpy} />
      </form>
    </PromptInputProvider>
  );
  return { isSubmitted: () => submitted, stopSpy };
}

describe("PromptInputSubmit while the Director streams", () => {
  it("keeps a live submit (queue) button beside Stop", () => {
    const { isSubmitted, stopSpy } = renderSubmit("streaming");

    const stopButton = screen.getByRole("button", { name: "Stop" });
    expect(stopButton).toHaveAttribute("type", "button");

    // Enter's target stays a real submit control, so a queued follow-up
    // flows through the normal submit path.
    const queueButton = screen.getByRole("button", { name: "Queue message" });
    expect(queueButton).toHaveAttribute("type", "submit");

    fireEvent.click(queueButton);
    expect(isSubmitted()).toBe(true);
    expect(stopSpy).not.toHaveBeenCalled();
  });

  it("stops the run from the Stop button without submitting", () => {
    const { isSubmitted, stopSpy } = renderSubmit("streaming", vi.fn());

    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(isSubmitted()).toBe(false);
  });

  it("renders a single Submit button when no run is active", () => {
    const { isSubmitted } = renderSubmit("ready");

    expect(screen.queryByRole("button", { name: "Queue message" })).toBeNull();
    const submitButton = screen.getByRole("button", { name: "Submit" });
    expect(submitButton).toHaveAttribute("type", "submit");

    fireEvent.click(submitButton);
    expect(isSubmitted()).toBe(true);
  });
});
