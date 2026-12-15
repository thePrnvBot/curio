import { usePromptInputController } from "@curio/ui/components/ai-elements/prompt-input";
import { useEffect, useRef } from "react";

import { readComposerDraft, writeComposerDraft } from "@/utils/chat-drafts";

/** Delay before a keystroke reaches localStorage; typing stays synchronous. */
const DRAFT_SAVE_DELAY_MS = 250;

/**
 * Keeps the composer text in localStorage, keyed per conversation. Renders
 * nothing and sits inside the PromptInputProvider so it can read and restore
 * the same state the textarea renders from.
 */
export function ChatDraftSync({ draftKey }: { draftKey: string }): null {
  // Depend on the stable setter and primitive value, not on the textInput
  // wrapper object: the provider recreates that object on every keystroke,
  // which would re-run both effects for no reason.
  const { setInput, value } = usePromptInputController().textInput;
  const restoredKeyRef = useRef<string | null>(null);

  // Restore once per conversation, after mount so server and client markup
  // agree on an empty composer for the hydration pass.
  useEffect(() => {
    if (restoredKeyRef.current === draftKey) {
      return;
    }
    const saved = readComposerDraft(draftKey);
    if (saved === "") {
      restoredKeyRef.current = draftKey;
      return;
    }
    const frame = requestAnimationFrame(() => {
      // Only mark the draft restored once the saved text is actually applied:
      // the persist effect below must not flush the still-empty composer over
      // the saved draft if the frame is delayed (for example in a background
      // tab).
      restoredKeyRef.current = draftKey;
      setInput(saved);
    });
    return () => cancelAnimationFrame(frame);
  }, [draftKey, setInput]);

  // Persist the draft while typing. Empty text removes the entry, so sending
  // a message (which clears the composer) also clears its stored draft.
  useEffect(() => {
    if (restoredKeyRef.current !== draftKey) {
      return;
    }
    const timer = window.setTimeout(() => {
      writeComposerDraft(draftKey, value);
    }, DRAFT_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draftKey, value]);

  return null;
}

/**
 * One-shot composer seeding for the landing prompt handoff. Applies after
 * mount (hydration-safe: server and client markup agree on an empty
 * composer), and ChatDraftSync then persists it like any other draft.
 */
export function ChatComposerSeed({ text }: { text: string }): null {
  const { setInput } = usePromptInputController().textInput;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setInput(text);
    });
    return () => cancelAnimationFrame(frame);
  }, [text, setInput]);

  return null;
}
