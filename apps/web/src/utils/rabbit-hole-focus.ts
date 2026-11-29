/**
 * Focus management for the Rabbit Hole overlay, which behaves as a real
 * modal without native `showModal()`: the window's backdrop, positioning and
 * animation are owned by the component, so the focus trap is explicit
 * instead of relying on the browser's top layer.
 */

/** Natively focusable elements, in DOM order. The query is deliberately
 * broad and the real filtering happens in code: component libraries
 * (Base UI) keep `tabindex="0"` on disabled controls, so a pure-selector
 * filter would still collect them. */
const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "select",
  "textarea",
  "[tabindex]",
].join(",");

/** Every element inside `root` that should take part in Tab order. */
export function focusableDialogElements(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (element) =>
      element.getAttribute("tabindex") !== "-1" &&
      !element.hasAttribute("disabled") &&
      element.getAttribute("aria-disabled") !== "true" &&
      element.closest("[hidden], [inert]") === null &&
      element.getAttribute("aria-hidden") !== "true"
  );
}

/**
 * Handles a Tab keydown so keyboard focus never leaves `root`.
 *
 * Focus wraps from the last element to the first (and back on Shift+Tab),
 * and if focus already escaped the overlay — or never entered it — the next
 * press pulls it back to the matching edge instead of walking the page
 * behind the modal. Returns true when the event was intercepted, in which
 * case `preventDefault` has already been called.
 */
export function trapTabKey(
  root: HTMLElement,
  event: {
    readonly shiftKey: boolean;
    readonly preventDefault: () => void;
  }
): boolean {
  const focusable = focusableDialogElements(root);
  if (focusable.length === 0) {
    // Nothing to cycle through — hold focus on the container itself.
    event.preventDefault();
    root.focus();
    return true;
  }
  const [first] = focusable;
  const last = focusable.at(-1);
  if (first === undefined || last === undefined) {
    return false;
  }
  const { activeElement } = document;
  if (
    activeElement === null ||
    activeElement === document.body ||
    !root.contains(activeElement)
  ) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return true;
  }
  if (event.shiftKey && (activeElement === root || activeElement === first)) {
    event.preventDefault();
    last.focus();
    return true;
  }
  if (!event.shiftKey && (activeElement === root || activeElement === last)) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}
