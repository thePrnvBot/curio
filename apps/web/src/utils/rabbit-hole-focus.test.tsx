import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { focusableDialogElements, trapTabKey } from "./rabbit-hole-focus";

function renderTrap(children: ReactNode): HTMLDivElement {
  const { container } = render(
    <div aria-label="trap-root" tabIndex={-1}>
      {children}
    </div>
  );
  return container.querySelector('[aria-label="trap-root"]') as HTMLDivElement;
}

afterEach(cleanup);

describe("focusableDialogElements", () => {
  it("finds focusable controls in DOM order", () => {
    const root = renderTrap(
      <>
        <button type="button">First</button>
        <a href="/somewhere">Somewhere page</a>
        <input type="text" />
        <textarea />
      </>
    );

    const focusable = focusableDialogElements(root);
    expect(focusable.map((element) => element.tagName)).toEqual([
      "BUTTON",
      "A",
      "INPUT",
      "TEXTAREA",
    ]);
  });

  it("skips disabled, hidden and non-focusable elements", () => {
    const root = renderTrap(
      <>
        <button disabled tabIndex={0} type="button">
          Disabled with tabindex kept
        </button>
        <button disabled type="button">
          Disabled
        </button>
        <div>
          <button hidden type="button">
            Hidden
          </button>
        </div>
        <p inert>
          <button type="button">Inert</button>
        </p>
        <a aria-disabled="true" href="/somewhere">
          Ghost destination
        </a>
        <button type="button">Visible</button>
        <div tabIndex={-1}>Presentation only</div>
      </>
    );
    // Decorative-and-focusable is an a11y contradiction real markup should
    // avoid; built imperatively so the fixture does not lint as a pattern.
    const decorative = document.createElement("div");
    decorative.setAttribute("aria-hidden", "true");
    decorative.setAttribute("tabindex", "0");
    root.append(decorative);

    const focusable = focusableDialogElements(root);
    expect(focusable).toHaveLength(1);
    expect(focusable[0]?.textContent).toBe("Visible");
  });
});

describe("trapTabKey", () => {
  it("wraps Tab from the last element to the first", () => {
    const root = renderTrap(
      <>
        <button id="a" type="button">
          First
        </button>
        <button id="b" type="button">
          Second
        </button>
        <button id="c" type="button">
          Last
        </button>
      </>
    );
    root.querySelector<HTMLElement>("#c")?.focus();

    const preventDefault = vi.fn();
    const handled = trapTabKey(root, { shiftKey: false, preventDefault });

    expect(handled).toBe(true);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(document.activeElement?.id).toBe("a");
  });

  it("wraps Shift+Tab from the first element to the last", () => {
    const root = renderTrap(
      <>
        <button id="a" type="button">
          First
        </button>
        <button id="b" type="button">
          Second
        </button>
      </>
    );
    root.querySelector<HTMLElement>("#a")?.focus();

    const preventDefault = vi.fn();
    const handled = trapTabKey(root, { shiftKey: true, preventDefault });

    expect(handled).toBe(true);
    expect(document.activeElement?.id).toBe("b");
  });

  it("lets the browser handle Tab in the middle of the list", () => {
    const root = renderTrap(
      <>
        <button id="a" type="button">
          First
        </button>
        <button id="b" type="button">
          Second
        </button>
        <button id="c" type="button">
          Last
        </button>
      </>
    );
    root.querySelector<HTMLElement>("#b")?.focus();

    const preventDefault = vi.fn();
    const handled = trapTabKey(root, { shiftKey: false, preventDefault });

    expect(handled).toBe(false);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("pulls focus back when it escaped to the body", () => {
    const root = renderTrap(
      <>
        <button id="a" type="button">
          First
        </button>
        <button id="b" type="button">
          Last
        </button>
      </>
    );
    (document.activeElement as HTMLElement | null)?.blur?.();

    const handled = trapTabKey(root, {
      shiftKey: false,
      preventDefault: vi.fn(),
    });

    expect(handled).toBe(true);
    expect(document.activeElement?.id).toBe("a");
  });

  it("picks the last element when focus escaped and Shift is held", () => {
    const root = renderTrap(
      <>
        <button id="a" type="button">
          First
        </button>
        <button id="b" type="button">
          Last
        </button>
      </>
    );
    (document.activeElement as HTMLElement | null)?.blur?.();

    const handled = trapTabKey(root, {
      shiftKey: true,
      preventDefault: vi.fn(),
    });

    expect(handled).toBe(true);
    expect(document.activeElement?.id).toBe("b");
  });

  it("routes Tab from the container itself to the first element", () => {
    const root = renderTrap(
      <button id="a" type="button">
        First
      </button>
    );
    root.focus();

    const handled = trapTabKey(root, {
      shiftKey: false,
      preventDefault: vi.fn(),
    });

    expect(handled).toBe(true);
    expect(document.activeElement?.id).toBe("a");
  });

  it("holds focus on the container when nothing inside is focusable", () => {
    const root = renderTrap(<p>Nothing to focus</p>);

    const handled = trapTabKey(root, {
      shiftKey: false,
      preventDefault: vi.fn(),
    });

    expect(handled).toBe(true);
    expect(document.activeElement).toBe(root);
  });
});
