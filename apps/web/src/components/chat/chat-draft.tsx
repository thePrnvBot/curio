import { usePromptInputController } from "@curio/ui/components/ai-elements/prompt-input";
import { useEffect, useRef } from "react";

import { readComposerDraft, writeComposerDraft } from "@/utils/chat-drafts";

const DRAFT_SAVE_DELAY_MS = 250;

/**
 * Keeps the composer text in localStorage, keyed per conversation. Renders
 * nothing and sits inside the PromptInputProvider so it can read and restore
 * the same state the textarea renders from.
 */
export function ChatDraftSync({ draftKey }: { draftKey: string }) {
  const { setInput, value } = usePromptInputController().textInput;
  const restoredKeyRef = useRef<string | null>(null);
  const pendingWriteRef = useRef<{ key: string; value: string } | null>(null);

  useEffect(() => {
    let frame: number | undefined;

    if (restoredKeyRef.current !== draftKey) {
      const saved = readComposerDraft(draftKey);

      if (saved === "") {
        restoredKeyRef.current = draftKey;
      } else {
        frame = requestAnimationFrame(() => {
          restoredKeyRef.current = draftKey;
          setInput(saved);
        });
      }
    }

    return () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  }, [draftKey, setInput]);

  useEffect(() => {
    let timer: number | undefined;

    if (restoredKeyRef.current === draftKey) {
      const pending = { key: draftKey, value };

      pendingWriteRef.current = pending;

      timer = window.setTimeout(() => {
        if (pendingWriteRef.current === pending) {
          pendingWriteRef.current = null;
        }

        writeComposerDraft(draftKey, value);
      }, DRAFT_SAVE_DELAY_MS);
    }

    return () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [draftKey, value]);

  useEffect(
    () => () => {
      const pending = pendingWriteRef.current;

      if (pending !== null) {
        pendingWriteRef.current = null;
        writeComposerDraft(pending.key, pending.value);
      }
    },
    []
  );

  return null;
}
