import { useEffect, useRef } from "react";
import type { RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function focusableElementsIn(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (element) => {
      const style = window.getComputedStyle(element);

      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        !element.hasAttribute("disabled")
      );
    }
  );
}

/**
 * Focus management shared by the mobile chat drawers: remembers the opener,
 * moves focus into the drawer, keeps Tab inside it, closes on Escape and
 * returns focus to the opener when the drawer closes. On desktop the same
 * sidebars are plain always-visible columns, so `isOpen` stays false and the
 * hook is inert.
 */
export function useMobileDrawerFocus({
  isOpen,
  onClose,
  drawerRef,
}: {
  isOpen: boolean;
  onClose: () => void;
  drawerRef: RefObject<HTMLElement | null>;
}) {
  const onCloseRef = useRef(onClose);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    let listening = false;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();

        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const currentDrawer = drawerRef.current;

      if (currentDrawer === null) {
        return;
      }

      const focusable = focusableElementsIn(currentDrawer);

      if (focusable.length === 0) {
        event.preventDefault();
        currentDrawer.focus();

        return;
      }

      const [first] = focusable;
      const last = focusable.at(-1);

      if (first === undefined || last === undefined) {
        return;
      }

      const { activeElement: active } = document;

      if (event.shiftKey) {
        if (active === first || !currentDrawer.contains(active)) {
          event.preventDefault();
          last.focus();
        }

        return;
      }

      if (active === last || !currentDrawer.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }

    if (isOpen) {
      wasOpenRef.current = true;
      const { activeElement } = document;
      openerRef.current =
        activeElement instanceof HTMLElement && activeElement !== document.body
          ? activeElement
          : null;

      const drawer = drawerRef.current;

      if (drawer !== null) {
        const initialFocusTarget = focusableElementsIn(drawer)[0] ?? drawer;
        initialFocusTarget.focus();
        window.addEventListener("keydown", handleKeyDown);
        listening = true;
      }
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const drawer = drawerRef.current;
      const { activeElement } = document;
      const focusInsideDrawer = drawer?.contains(activeElement) ?? false;

      if (focusInsideDrawer || activeElement === document.body) {
        openerRef.current?.focus();
      }
    }

    return () => {
      if (listening) {
        window.removeEventListener("keydown", handleKeyDown);
      }
    };
  }, [drawerRef, isOpen]);
}
