import {
  PromptInputProvider,
  PromptInputSubmit,
} from "@curio/ui/components/ai-elements/prompt-input";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ChatStatus } from "ai";
import { describe, expect, it, vi } from "vitest";

/** The submit control lives inside the composer form, like the real chat. */
function SubmitHarness(props: {
  readonly onStop: () => void;
  readonly onSubmit: () => void;
  readonly status: ChatStatus;
}) {
  return (
    <PromptInputProvider>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          props.onSubmit();
        }}
      >
        <PromptInputSubmit onStop={props.onStop} status={props.status} />
      </form>
    </PromptInputProvider>
  );
}

describe("PromptInputSubmit", () => {
  it("submits when no run is active", () => {
    const onSubmit = vi.fn();
    render(
      <SubmitHarness onStop={vi.fn()} onSubmit={onSubmit} status="ready" />
    );

    const submit = screen.getByRole("button", { name: "Submit" });
    expect(submit).toHaveAttribute("type", "submit");
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();

    fireEvent.click(submit);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("becomes the stop control while the Director is streaming", () => {
    const onSubmit = vi.fn();
    const onStop = vi.fn();
    render(
      <SubmitHarness onStop={onStop} onSubmit={onSubmit} status="streaming" />
    );

    const stop = screen.getByRole("button", { name: "Stop" });
    expect(stop).toHaveAttribute("type", "button");
    // One control, one state: no submit or queue button beside it.
    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Queue message" })).toBeNull();

    fireEvent.click(stop);
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("swaps back to submit once the run settles", () => {
    const onSubmit = vi.fn();
    const onStop = vi.fn();
    const { rerender } = render(
      <SubmitHarness onStop={onStop} onSubmit={onSubmit} status="submitted" />
    );

    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    rerender(
      <SubmitHarness onStop={onStop} onSubmit={onSubmit} status="ready" />
    );

    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onStop).not.toHaveBeenCalled();
  });

  it("keeps submitting when a run ended in error", () => {
    const onSubmit = vi.fn();
    render(
      <SubmitHarness onStop={vi.fn()} onSubmit={onSubmit} status="error" />
    );

    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
