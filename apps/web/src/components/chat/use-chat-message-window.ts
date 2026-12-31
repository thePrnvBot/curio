import type { UIMessage } from "ai";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";

import {
  findScrollableAncestor,
  scrollToSessionMessage,
} from "@/utils/chat-scroll";
import { playInteractionCue } from "@/utils/sound";

const MESSAGE_WINDOW_STEP = 50;

export function useChatMessageWindow({
  displayMessages,
  rawMessageCount,
}: {
  readonly displayMessages: readonly UIMessage[];
  readonly rawMessageCount: number;
}) {
  const [visibleMessageCount, setVisibleMessageCount] =
    useState(MESSAGE_WINDOW_STEP);

  const hiddenMessageCount = Math.max(
    0,
    displayMessages.length - visibleMessageCount
  );

  const visibleMessages =
    hiddenMessageCount > 0
      ? displayMessages.slice(hiddenMessageCount)
      : displayMessages;

  const loadEarlierAnchorRef = useRef<{
    scroller: HTMLElement;
    previousScrollHeight: number;
  } | null>(null);

  useLayoutEffect(() => {
    const anchor = loadEarlierAnchorRef.current;

    if (anchor === null) {
      return;
    }

    loadEarlierAnchorRef.current = null;
    const grown = anchor.scroller.scrollHeight - anchor.previousScrollHeight;

    if (grown > 0) {
      anchor.scroller.scrollTo({
        behavior: "instant",
        top: anchor.scroller.scrollTop + grown,
      });
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the anchor lives in a ref; this dependency exists so the effect re-runs after the window expands
  }, [hiddenMessageCount]);

  function loadEarlierMessages(event: ReactMouseEvent<HTMLButtonElement>) {
    const scroller = findScrollableAncestor(event.currentTarget);

    if (scroller !== null) {
      loadEarlierAnchorRef.current = {
        scroller,
        previousScrollHeight: scroller.scrollHeight,
      };
    }

    playInteractionCue("tap", { emphasis: "subtle" });
    setVisibleMessageCount((count) => count + MESSAGE_WINDOW_STEP);
  }

  const handleJumpToMessage = useCallback(
    (messageId: string) => {
      if (hiddenMessageCount > 0) {
        setVisibleMessageCount(rawMessageCount);
        requestAnimationFrame(() => {
          scrollToSessionMessage(messageId);
        });

        return;
      }

      scrollToSessionMessage(messageId);
    },
    [hiddenMessageCount, rawMessageCount]
  );

  const lastTextAssistantIndex = visibleMessages.findLastIndex(
    (message) =>
      message.role === "assistant" &&
      message.parts.some(
        (part) => part.type === "text" && part.text.trim() !== ""
      )
  );

  return {
    handleJumpToMessage,
    hiddenMessageCount,
    lastTextAssistantIndex,
    loadEarlierMessages,
    visibleMessages,
  };
}
