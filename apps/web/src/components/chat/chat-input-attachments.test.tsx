import {
  PromptInputProvider,
  usePromptInputController,
} from "@curio/ui/components/ai-elements/prompt-input";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PromptInputAttachmentsDisplay } from "./chat-input-attachments";

const createObjectURL = vi.fn(() => "blob:staged");
const revokeObjectURL = vi.fn();

beforeEach(() => {
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  // jsdom does not implement object URLs; staging a file depends on them.
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: createObjectURL,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: revokeObjectURL,
  });
});

/** Stages files through the real controller, then renders the chip strip. */
function AttachmentHarness(props: { readonly names: readonly string[] }) {
  const { attachments } = usePromptInputController();
  return (
    <>
      <button
        onClick={() => {
          attachments.add(
            props.names.map((name) => new File(["content"], name))
          );
        }}
        type="button"
      >
        Stage files
      </button>
      <PromptInputAttachmentsDisplay />
    </>
  );
}

function renderAttachments(names: readonly string[]) {
  render(
    <PromptInputProvider>
      <AttachmentHarness names={names} />
    </PromptInputProvider>
  );
  fireEvent.click(screen.getByRole("button", { name: "Stage files" }));
}

describe("PromptInputAttachmentsDisplay", () => {
  it("removes a staged file when its chip is dismissed", async () => {
    renderAttachments(["main.ts"]);

    expect(await screen.findByText("main.ts")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove main.ts" }));

    expect(screen.queryByText("main.ts")).toBeNull();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:staged");
  });

  it("removes only the dismissed file", async () => {
    renderAttachments(["main.ts", "notes.md"]);

    expect(await screen.findByText("main.ts")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove main.ts" }));

    expect(screen.queryByText("main.ts")).toBeNull();
    expect(screen.getByText("notes.md")).toBeInTheDocument();
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
  });
});
