const MESSAGE_SCROLL_EDGE_PADDING_PX = 16;

export function findScrollableAncestor(element: HTMLElement) {
  let ancestor = element.parentElement;

  while (ancestor !== null) {
    const { overflowY } = getComputedStyle(ancestor);

    const handlesVerticalScroll =
      overflowY === "auto" || overflowY === "scroll";

    if (
      handlesVerticalScroll &&
      ancestor.scrollHeight > ancestor.clientHeight
    ) {
      return ancestor;
    }

    ancestor = ancestor.parentElement;
  }

  return null;
}

export function scrollToSessionMessage(messageId: string) {
  const target = document.querySelector<HTMLElement>(
    `[data-message-id="${CSS.escape(messageId)}"]`
  );

  if (target === null) {
    return;
  }

  const scroller = findScrollableAncestor(target);

  if (scroller !== null) {
    const scrollMarginTop =
      Number(getComputedStyle(target).scrollMarginTop.replace(/px$/u, "")) || 0;

    const targetTop =
      scroller.scrollTop +
      target.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top -
      MESSAGE_SCROLL_EDGE_PADDING_PX -
      scrollMarginTop;

    const motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");

    const reduceMotion = motionQuery?.matches ?? false;

    scroller.scrollTo({
      behavior: reduceMotion ? "instant" : "smooth",
      top: Math.max(0, targetTop),
    });
  }

  target.focus({ preventScroll: true });
}
