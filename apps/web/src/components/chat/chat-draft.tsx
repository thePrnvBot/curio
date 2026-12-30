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
      timer = window.setTimeout(() => {
        writeComposerDraft(draftKey, value);
      }, DRAFT_SAVE_DELAY_MS);
    }

    return () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [draftKey, value]);

  return null;
}

/**
 * One-shot composer seeding for the landing prompt handoff. Applies after
 * mount (hydration-safe: server and client markup agree on an empty
 * composer), and ChatDraftSync then persists it like any other draft.
 */
export function ChatComposerSeed({ text }: { text: string }) {
  const { setInput } = usePromptInputController().textInput;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setInput(text);
    });

    return () =>{  cancelAnimationFrame(frame); };
  }, [text, setInput]);

  return null;
}
