import { fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { useMobileDrawerFocus } from "./use-mobile-drawer-focus";

function DrawerHarness({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const drawerRef = useRef<HTMLDivElement>(null);
  useMobileDrawerFocus({ drawerRef, isOpen, onClose });
  return (
    <div ref={drawerRef} tabIndex={-1}>
      <button type="button">First</button>
      <button type="button">Last</button>
    </div>
  );
}

describe("useMobileDrawerFocus", () => {
  it("focuses into the drawer, traps Tab, closes on Escape and restores focus", () => {
    const onClose = vi.fn();
    const opener = document.createElement("button");
    opener.textContent = "Open";
    document.body.append(opener);
    opener.focus();

    const { getByText, rerender } = render(
      <DrawerHarness isOpen={false} onClose={onClose} />
    );
    rerender(<DrawerHarness isOpen onClose={onClose} />);

    const first = getByText("First");
    const last = getByText("Last");
    expect(document.activeElement).toBe(first);

    last.focus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(<DrawerHarness isOpen={false} onClose={onClose} />);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
