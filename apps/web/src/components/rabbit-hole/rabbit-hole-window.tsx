import { buildRabbitHoleFollowUpPrompt } from "@curio/api/infrastructure/rabbit-hole/digest";
import {
  buildProxyUrl,
  proxyBasePath,
} from "@curio/api/infrastructure/rabbit-hole/proxy-url";
import type {
  RabbitHoleHighlight,
  RabbitHoleMedia,
  RabbitHoleNote,
  RabbitHolePageSummary,
  RabbitHoleState,
  RabbitHoleStats,
  RabbitHoleVisit,
} from "@curio/api/infrastructure/rabbit-hole/types";
import {
  formatRabbitHoleDuration,
  normalizeRabbitHoleUrl,
  rabbitHoleHost,
} from "@curio/api/infrastructure/rabbit-hole/url";
import { MessageResponse } from "@curio/ui/components/ai-elements/message";
import { Button } from "@curio/ui/components/button";
import { Input } from "@curio/ui/components/input";
import { Textarea } from "@curio/ui/components/textarea";
import { cn } from "@curio/ui/lib/utils";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BookOpenIcon,
  EyeOffIcon,
  GlobeIcon,
  HighlighterIcon,
  Loader2Icon,
  Maximize2Icon,
  Minimize2Icon,
  NotebookPenIcon,
  RabbitIcon,
  RotateCwIcon,
  SendIcon,
  SparklesIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent as ReactFormEvent } from "react";
import { toast } from "sonner";

import { trapTabKey } from "@/utils/rabbit-hole-focus";

interface EndPayload {
  readonly digest: string;
  /** Raw deterministic trail sent to the Director as source material. */
  readonly sourceDigest: string;
  readonly pages: readonly RabbitHolePageSummary[];
  readonly stats: RabbitHoleStats;
  readonly topic: string | null;
}

type Phase = "loading" | "live" | "ending" | "wrapup" | "error";

function chromeStatusLabel(phase: Phase): string {
  if (phase === "loading") {
    return "Opening Rabbit Hole…";
  }
  if (phase === "wrapup") {
    return "Session recap";
  }
  return "Rabbit Hole";
}

interface NavigationState {
  readonly index: number;
  readonly urls: readonly string[];
}

/** A note the learner just pinned: on screen before the route answers, with
 * the Director's acknowledgement patched in once it does. */
interface PendingNote {
  readonly id: string;
  readonly text: string;
  readonly url: string;
}

interface TrackerMessage {
  readonly __curio?: boolean;
  readonly event?: "activity" | "error" | "page" | "ready" | "selection";
  readonly media?: readonly RabbitHoleMedia[];
  readonly quote?: string;
  readonly requestId?: string;
  readonly scroll?: number;
  readonly sessionId?: string;
  readonly text?: string;
  readonly title?: string;
  readonly token?: string;
  readonly url?: string;
}

const MAX_NAVIGATION_ENTRIES = 50;
const SANDBOX_BASE =
  "allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock";

/**
 * Proxied pages need a real same-origin document so cookies, storage, module
 * scripts and fetch behave like a normal tab. On loopback we get that without
 * exposing Curio's origin by loading the proxy from the other loopback
 * hostname (localhost <-> 127.0.0.1), which is a separate origin.
 */
function loopbackFrameOrigin(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  const { hostname, port, protocol } = window.location;
  if (hostname !== "localhost" && hostname !== "127.0.0.1") {
    return null;
  }
  const alternateHost = hostname === "localhost" ? "127.0.0.1" : "localhost";
  return `${protocol}//${alternateHost}${port === "" ? "" : `:${port}`}`;
}

/** Absolute frame URL when the proxy can safely use a distinct loopback origin. */
function toFrameUrl(proxyUrl: string): string {
  const origin = loopbackFrameOrigin();
  return origin === null ? proxyUrl : `${origin}${proxyUrl}`;
}

function postJson(url: string, body?: unknown): Promise<Response> {
  return fetch(url, {
    credentials: "include",
    method: "POST",
    ...(body === undefined
      ? {}
      : {
          body: JSON.stringify(body),
          headers: { "Content-Type": "application/json" },
        }),
  });
}

/** Fire-and-forget POST: tracker updates and purges must never block the UI. */
async function postQuietly(url: string, body?: unknown): Promise<void> {
  try {
    await postJson(url, body);
  } catch {
    // The next tracker update (or the purge timer) covers a dropped request.
  }
}

function pushNavigation(
  current: NavigationState,
  url: string
): NavigationState {
  if (current.urls[current.index] === url) {
    return current;
  }
  const urls = current.urls.slice(0, current.index + 1);
  urls.push(url);
  const trimmed = urls.slice(-MAX_NAVIGATION_ENTRIES);
  return { index: trimmed.length - 1, urls: trimmed };
}

function syncNavigation(
  current: NavigationState,
  url: string
): NavigationState {
  if (current.urls[current.index] === url) {
    return current;
  }
  if (current.index > 0 && current.urls[current.index - 1] === url) {
    return { ...current, index: current.index - 1 };
  }
  if (
    current.index + 1 < current.urls.length &&
    current.urls[current.index + 1] === url
  ) {
    return { ...current, index: current.index + 1 };
  }
  return pushNavigation(current, url);
}

/**
 * The expandable browser window.
 *
 * The page itself is a live iframe through the local proxy, not a screencast:
 * native scroll, selection, links, forms and keyboard input all work. A tiny
 * injected script posts the trail and selection back to this component, which
 * is the only side allowed to write the authenticated session.
 */
// oxlint-disable-next-line complexity -- one dialog owns the proxied browser wiring; splitting it would thread a dozen refs through props
export function RabbitHoleWindow({
  onClose,
  onSendPrompt,
  sessionId,
}: {
  readonly onClose: () => void;
  readonly onSendPrompt: (prompt: string) => void;
  readonly sessionId: string;
}) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [browser, setBrowser] = useState<RabbitHoleState | null>(null);
  const [visits, setVisits] = useState<readonly RabbitHoleVisit[]>([]);
  const [notes, setNotes] = useState<readonly RabbitHoleNote[]>([]);
  /** Optimistic pins: rendered immediately, replaced by the route's note. */
  const [pendingNotes, setPendingNotes] = useState<readonly PendingNote[]>([]);
  const [highlights, setHighlights] = useState<readonly RabbitHoleHighlight[]>(
    []
  );
  const [endPayload, setEndPayload] = useState<EndPayload | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [addressDraft, setAddressDraft] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [notePending, setNotePending] = useState(false);
  const [takeaways, setTakeaways] = useState("");
  const [errorMessage, setErrorMessage] = useState("Session unavailable");
  const errorSourceRef = useRef<"finish" | "load">("load");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [iframeUrl, setIframeUrl] = useState<string | null>(null);
  const [frameReady, setFrameReady] = useState(false);
  // Bumped on every user navigation; a snapshot that resolves after one must
  // not clobber the URL the learner already moved to.
  const navigationEpochRef = useRef(0);
  const [navigation, setNavigation] = useState<NavigationState>({
    index: -1,
    urls: [],
  });
  // The X button opens this instead of ending outright, so a digest is never
  // triggered by a stray click.
  const [isConfirmingEnd, setIsConfirmingEnd] = useState(false);
  // Set when the SSE stream gave up (readyState CLOSED) rather than retrying.
  const [liveUpdatesPaused, setLiveUpdatesPaused] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const keepBrowsingRef = useRef<HTMLButtonElement | null>(null);
  const endConfirmationRef = useRef<HTMLDivElement | null>(null);
  const endSessionRef = useRef<HTMLButtonElement | null>(null);
  const focusedAddressOnceRef = useRef(false);
  const finishGuardRef = useRef(false);
  const selectionRef = useRef<{
    readonly requestId: string;
    readonly resolve: (quote: string) => void;
  } | null>(null);

  const proxyToken = browser?.proxyToken ?? "";
  const basePath = useMemo(
    () => (proxyToken === "" ? null : proxyBasePath(sessionId, proxyToken)),
    [proxyToken, sessionId]
  );
  const currentUrl = browser?.url ?? "";
  const address = addressDraft ?? currentUrl;

  const sendCommand = useCallback(
    (command: string, extra: Record<string, unknown> = {}) => {
      iframeRef.current?.contentWindow?.postMessage(
        {
          __curioCommand: true,
          command,
          sessionId,
          token: proxyToken,
          ...extra,
        },
        "*"
      );
    },
    [proxyToken, sessionId]
  );

  const finish = useCallback(async () => {
    if (finishGuardRef.current) {
      return;
    }
    finishGuardRef.current = true;
    errorSourceRef.current = "finish";
    setPhase("ending");
    try {
      const response = await postJson(
        `/api/rabbit-hole/${encodeURIComponent(sessionId)}/end`
      );
      if (!response.ok) {
        finishGuardRef.current = false;
        setErrorMessage(
          response.status === 404
            ? "This Rabbit Hole has already been discarded."
            : "The session could not be digested."
        );
        setPhase("error");
        return;
      }
      const payload = (await response.json()) as EndPayload;
      setEndPayload(payload);
      setPhase("wrapup");
    } catch {
      finishGuardRef.current = false;
      setErrorMessage("The session could not be digested.");
      setPhase("error");
    }
  }, [sessionId]);

  /** Hides the overlay without ending anything: the server-side browser keeps
   * running, and the chat's Rabbit Hole tool card reopens the window (a page
   * reload also re-attaches to the live session). */
  const hideWindow = useCallback((): void => {
    onClose();
  }, [onClose]);

  const cancelEndConfirmation = useCallback((): void => {
    setIsConfirmingEnd(false);
    endSessionRef.current?.focus();
  }, []);

  // The window is a real modal without native showModal(): focus enters with
  // it, Tab is trapped inside (below), and closing returns focus to whatever
  // the learner was on before the window opened.
  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialogRef.current?.focus();
    return () => {
      if (previouslyFocused !== null && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, []);

  // Keyboard for the whole overlay: Escape dismisses — hiding a live session,
  // never ending it (the X is the only path to an end) — and Tab wraps inside
  // the dialog so focus cannot reach the page behind it. The capture listener
  // also catches focus that escaped to <body> and pulls it back.
  useEffect(() => {
    function onKeyDown(keyboardEvent: KeyboardEvent): void {
      const dialog = dialogRef.current;
      if (dialog === null) {
        return;
      }
      if (keyboardEvent.key === "Escape") {
        keyboardEvent.preventDefault();
        if (isConfirmingEnd) {
          cancelEndConfirmation();
          return;
        }
        if (phase === "live" || phase === "loading") {
          hideWindow();
          return;
        }
        if (phase === "wrapup" || phase === "error") {
          onClose();
        }
        // phase === "ending": the digest is already in flight; let it land.
        return;
      }
      if (keyboardEvent.key === "Tab") {
        const trapRoot = isConfirmingEnd ? endConfirmationRef.current : dialog;
        if (trapRoot !== null) {
          trapTabKey(trapRoot, keyboardEvent);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [cancelEndConfirmation, isConfirmingEnd, onClose, phase, hideWindow]);

  // Browsing focus lands in the omnibox as soon as it exists; after that the
  // learner's focus is left alone.
  useEffect(() => {
    if (phase !== "live" || focusedAddressOnceRef.current) {
      return;
    }
    focusedAddressOnceRef.current = true;
    addressInputRef.current?.focus();
  }, [phase]);

  // The end confirmation focuses its safe action, so Enter keeps the session
  // alive and ending stays a deliberate choice.
  useEffect(() => {
    if (isConfirmingEnd) {
      keepBrowsingRef.current?.focus();
    }
  }, [isConfirmingEnd]);

  // Initial snapshot, so a reload can reattach before the stream opens.
  useEffect(() => {
    let cancelled = false;
    const epochAtStart = navigationEpochRef.current;

    async function loadSession(): Promise<void> {
      errorSourceRef.current = "load";
      try {
        const response = await fetch(
          `/api/rabbit-hole/${encodeURIComponent(sessionId)}`,
          { credentials: "include" }
        );
        if (!response.ok) {
          if (!cancelled) {
            setErrorMessage(
              response.status === 404
                ? "This Rabbit Hole has already been discarded."
                : "Could not load the session."
            );
            setPhase("error");
          }
          return;
        }
        const payload = (await response.json()) as {
          highlights?: readonly RabbitHoleHighlight[];
          notes: readonly RabbitHoleNote[];
          state: RabbitHoleState;
          visits: readonly RabbitHoleVisit[];
        };
        if (cancelled) {
          return;
        }
        // A navigation that happened while the snapshot was in flight wins:
        // keep its URL and leave the history/iframe to the navigation path.
        const navigatedDuringLoad = navigationEpochRef.current !== epochAtStart;
        setBrowser((current) =>
          navigatedDuringLoad && current !== null
            ? { ...payload.state, url: current.url }
            : payload.state
        );
        setVisits(payload.visits);
        setNotes(payload.notes);
        setHighlights(payload.highlights ?? []);
        if (payload.state.status === "ended") {
          void finish();
          return;
        }
        if (!navigatedDuringLoad && payload.state.url !== "") {
          const base = proxyBasePath(sessionId, payload.state.proxyToken);
          setIframeUrl(toFrameUrl(buildProxyUrl(base, payload.state.url)));
          setNavigation({ index: 0, urls: [payload.state.url] });
        }
        setPhase("live");
      } catch {
        if (!cancelled) {
          setErrorMessage("Could not load the session.");
          setPhase("error");
        }
      }
    }

    void loadSession();
    return () => {
      cancelled = true;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- loadAttempt exists to restart the snapshot request
  }, [finish, loadAttempt, sessionId]);

  // Live feed: trail, notes, state and the ending signal. There are no frames.
  useEffect(() => {
    const source = new EventSource(
      `/api/rabbit-hole/${encodeURIComponent(sessionId)}/stream`
    );
    const onState = (event: MessageEvent<string>): void => {
      try {
        setBrowser(JSON.parse(event.data) as RabbitHoleState);
      } catch {
        // Ignore a malformed frame; the next one will replace it.
      }
    };
    const onVisits = (event: MessageEvent<string>): void => {
      try {
        const payload = JSON.parse(event.data) as {
          visits: readonly RabbitHoleVisit[];
        };
        setVisits(payload.visits);
      } catch {
        // Ignore.
      }
    };
    const onNotes = (event: MessageEvent<string>): void => {
      try {
        const payload = JSON.parse(event.data) as {
          notes: readonly RabbitHoleNote[];
        };
        setNotes(payload.notes);
        // A note that landed server-side supersedes its optimistic
        // placeholder (the acknowledgement arrives with this list).
        setPendingNotes((current) =>
          current.filter(
            (pending) =>
              !payload.notes.some((note) => note.text === pending.text)
          )
        );
      } catch {
        // Ignore.
      }
    };
    const onEnded = (): void => {
      source.close();
      if (!finishGuardRef.current) {
        void finish();
      }
    };
    const onStreamError = (): void => {
      // EventSource retries transient drops on its own; CLOSED means the
      // stream ended for good (server closed it or the session is gone).
      // Say so instead of letting the sidebar silently freeze.
      if (source.readyState === EventSource.CLOSED) {
        setLiveUpdatesPaused(true);
      }
    };

    source.addEventListener("state", onState as EventListener);
    source.addEventListener("visits", onVisits as EventListener);
    source.addEventListener("notes", onNotes as EventListener);
    source.addEventListener("ended", onEnded);
    source.addEventListener("error", onStreamError);
    return () => {
      source.removeEventListener("state", onState as EventListener);
      source.removeEventListener("visits", onVisits as EventListener);
      source.removeEventListener("notes", onNotes as EventListener);
      source.removeEventListener("ended", onEnded);
      source.removeEventListener("error", onStreamError);
      source.close();
    };
  }, [finish, sessionId]);

  // The injected tracker is the only thing that can read the sandboxed DOM.
  useEffect(() => {
    if (proxyToken === "") {
      return;
    }
    const onMessage = (event: MessageEvent): void => {
      const frame = iframeRef.current;
      if (frame === null || event.source !== frame.contentWindow) {
        return;
      }
      const data = event.data as TrackerMessage | null;
      if (
        data === null ||
        data.__curio !== true ||
        data.sessionId !== sessionId ||
        data.token !== proxyToken
      ) {
        return;
      }

      if (data.event === "selection") {
        const pending = selectionRef.current;
        if (pending !== null && pending.requestId === data.requestId) {
          selectionRef.current = null;
          pending.resolve(data.quote ?? "");
        }
        return;
      }

      const url = typeof data.url === "string" ? data.url : "";
      if (data.event === "ready") {
        setFrameReady(true);
        setPhase((current) => (current === "loading" ? "live" : current));
        return;
      }
      if (data.event === "error") {
        setFrameReady(true);
        toast.error("This page did not finish loading inside the Rabbit Hole.");
        return;
      }
      if (url === "") {
        return;
      }

      if (data.event === "page") {
        setFrameReady(true);
        setPhase((current) => (current === "loading" ? "live" : current));
        setNavigation((current) => syncNavigation(current, url));
        setBrowser((current) =>
          current === null
            ? current
            : {
                ...current,
                loading: false,
                title:
                  typeof data.title === "string" && data.title !== ""
                    ? data.title
                    : current.title,
                url,
              }
        );
        void postQuietly(
          `/api/rabbit-hole/${encodeURIComponent(sessionId)}/track`,
          {
            kind: "page",
            media: data.media,
            scroll: data.scroll,
            text: data.text,
            title: data.title,
            url,
          }
        );
        return;
      }

      if (data.event === "activity") {
        // Activity also repairs the address bar if the first `page` message
        // landed before this listener existed.
        setFrameReady(true);
        setPhase((current) => (current === "loading" ? "live" : current));
        setNavigation((current) => syncNavigation(current, url));
        setBrowser((current) =>
          current === null
            ? current
            : {
                ...current,
                loading: false,
                title:
                  typeof data.title === "string" && data.title !== ""
                    ? data.title
                    : current.title,
                url,
              }
        );
        void postQuietly(
          `/api/rabbit-hole/${encodeURIComponent(sessionId)}/track`,
          {
            kind: "activity",
            scroll: data.scroll,
            title: data.title,
            url,
          }
        );
      }
    };

    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
    };
  }, [proxyToken, sessionId]);

  // A page that never runs the tracker still deserves to become visible.
  useEffect(() => {
    if (iframeUrl === null || frameReady) {
      return;
    }
    const timer = window.setTimeout(() => {
      setFrameReady(true);
    }, 8000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [frameReady, iframeUrl]);

  const navigate = useCallback(
    (rawUrl: string) => {
      if (basePath === null) {
        return;
      }
      const url = normalizeRabbitHoleUrl(rawUrl);
      if (url === null) {
        return;
      }
      navigationEpochRef.current += 1;
      setNavigation((current) => pushNavigation(current, url));
      if (currentUrl === url) {
        sendCommand("reload");
        return;
      }
      setFrameReady(false);
      setIframeUrl(toFrameUrl(buildProxyUrl(basePath, url)));
      setAddressDraft(null);
      setBrowser((current) =>
        current === null ? current : { ...current, loading: true, url }
      );
    },
    [basePath, currentUrl, sendCommand]
  );

  const goBack = useCallback(() => {
    if (basePath === null || navigation.index <= 0) {
      return;
    }
    const index = navigation.index - 1;
    const url = navigation.urls[index];
    if (url === undefined) {
      return;
    }
    setNavigation({ ...navigation, index });
    setFrameReady(false);
    setIframeUrl(toFrameUrl(buildProxyUrl(basePath, url)));
  }, [basePath, navigation]);

  const goForward = useCallback(() => {
    if (basePath === null || navigation.index >= navigation.urls.length - 1) {
      return;
    }
    const index = navigation.index + 1;
    const url = navigation.urls[index];
    if (url === undefined) {
      return;
    }
    setNavigation({ ...navigation, index });
    setFrameReady(false);
    setIframeUrl(toFrameUrl(buildProxyUrl(basePath, url)));
  }, [basePath, navigation]);

  const reload = useCallback(() => {
    setFrameReady(false);
    sendCommand("reload");
  }, [sendCommand]);

  // oxlint-disable-next-line arrow-body-style -- the block owns the pending-request ref and its timeout
  const requestSelection = useCallback((): Promise<string> => {
    // oxlint-disable-next-line promise/avoid-new -- a request/response pair with the sandboxed frame is inherently event-based
    return new Promise<string>((resolve) => {
      const previous = selectionRef.current;
      if (previous !== null) {
        previous.resolve("");
      }
      const requestId = `sel_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const timer = window.setTimeout(() => {
        if (selectionRef.current?.requestId === requestId) {
          selectionRef.current = null;
          resolve("");
        }
      }, 3000);
      selectionRef.current = {
        requestId,
        resolve: (quote) => {
          window.clearTimeout(timer);
          resolve(quote);
        },
      };
      sendCommand("capture-selection", { requestId });
    });
  }, [sendCommand]);

  const submitAddress = (event: ReactFormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    navigate(address);
    // Focus stays in the omnibox — submitting used to blur to <body>,
    // dropping the learner out of the window mid-browsing.
    addressInputRef.current?.focus();
  };

  const submitNote = async (): Promise<void> => {
    const text = noteText.trim();
    if (text === "" || notePending) {
      return;
    }
    // The pin is on screen immediately; the Director's acknowledgement is
    // patched in when the route answers.
    const placeholderId = `pending_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2)}`;
    setPendingNotes((current) => [
      ...current,
      { id: placeholderId, text, url: currentUrl },
    ]);
    setNoteText("");
    setNotePending(true);
    const releasePlaceholder = (): void => {
      setPendingNotes((current) =>
        current.filter((pending) => pending.id !== placeholderId)
      );
    };
    // No try/finally here: the React Compiler does not lower finalizers in
    // component bodies.
    try {
      const response = await postJson(
        `/api/rabbit-hole/${encodeURIComponent(sessionId)}/note`,
        { text }
      );
      if (response.ok) {
        const payload = (await response.json()) as { note: RabbitHoleNote };
        releasePlaceholder();
        setNotes((current) =>
          current.some((note) => note.id === payload.note.id)
            ? current
            : [...current, payload.note]
        );
      } else {
        releasePlaceholder();
        // Only refill the box if the learner has not typed since — the
        // failed text belongs to them, not to the input's current draft.
        setNoteText((current) => (current === "" ? text : current));
        toast.error("Couldn't save the note — try again");
      }
    } catch {
      releasePlaceholder();
      setNoteText((current) => (current === "" ? text : current));
      toast.error("Couldn't save the note — try again");
    }
    setNotePending(false);
  };

  const captureHighlight = async (): Promise<void> => {
    const quote = await requestSelection();
    if (quote.trim() === "") {
      toast.info(
        "Drag across the text in the page first, then press Highlight."
      );
      return;
    }
    let response: Response;
    try {
      response = await postJson(
        `/api/rabbit-hole/${encodeURIComponent(sessionId)}/highlight`,
        { quote }
      );
    } catch {
      toast.error("Couldn't reach the page");
      return;
    }
    if (response.status === 422) {
      toast.info(
        "Drag across the text in the page first, then press Highlight."
      );
      return;
    }
    if (!response.ok) {
      toast.error("Couldn't capture that highlight");
      return;
    }
    try {
      const payload = (await response.json()) as {
        highlight: RabbitHoleHighlight;
      };
      setHighlights((current) => [...current, payload.highlight]);
      toast.success("Highlight captured");
    } catch {
      toast.error("Couldn't capture that highlight");
    }
  };

  const discard = useCallback(async () => {
    if (isDiscarding) {
      return;
    }
    setIsDiscarding(true);
    try {
      const response = await postJson(
        `/api/rabbit-hole/${encodeURIComponent(sessionId)}/discard`
      );
      if (!response.ok) {
        setIsDiscarding(false);
        toast.error("Couldn't discard the session. Please try again.");
        return;
      }
      setIsDiscarding(false);
      onClose();
    } catch {
      setIsDiscarding(false);
      toast.error("Couldn't reach the session. Please try again.");
    }
  }, [isDiscarding, onClose, sessionId]);

  const chooseTarget = (target: "recap" | "course"): void => {
    if (endPayload === null) {
      return;
    }
    const prompt = buildRabbitHoleFollowUpPrompt({
      digest: endPayload.sourceDigest || endPayload.digest,
      takeaways,
      target,
    });
    void postQuietly(
      `/api/rabbit-hole/${encodeURIComponent(sessionId)}/discard`
    );
    onSendPrompt(prompt);
    onClose();
  };

  const stats = endPayload?.stats;
  const endedState = endPayload?.topic ?? browser?.topic ?? "Your Rabbit Hole";

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-2 backdrop-blur-sm sm:p-4">
      <dialog
        aria-label="Rabbit Hole"
        aria-modal="true"
        className={cn(
          "bg-background text-foreground border-border/80 static m-0 flex w-full flex-col overflow-hidden border p-0 shadow-2xl shadow-black/20 transition-[max-width,max-height,border-radius] duration-200",
          expanded
            ? "h-full max-h-screen max-w-none rounded-none"
            : "h-[88vh] max-h-[980px] max-w-[1540px] rounded-2xl"
        )}
        open
        ref={dialogRef}
        tabIndex={-1}
      >
        {/* Browser chrome: tab strip + navigation toolbar */}
        <header className="bg-muted/50 border-border/70 flex shrink-0 flex-col border-b">
          <div className="flex items-end gap-2 px-3 pt-2.5">
            <div
              aria-hidden="true"
              className="hidden items-center gap-1.5 pb-2.5 sm:flex"
            >
              <span className="size-3 rounded-full bg-[#ff5f57]" />
              <span className="size-3 rounded-full bg-[#febc2e]" />
              <span className="size-3 rounded-full bg-[#28c840]" />
            </div>
            <div className="bg-background border-border/70 flex max-w-[440px] min-w-0 flex-1 items-center gap-2 rounded-t-xl border border-b-0 px-3 py-2">
              <RabbitIcon className="text-foreground size-3.5 shrink-0" />
              <span className="text-foreground truncate text-xs font-medium">
                {browser?.title !== undefined && browser.title !== ""
                  ? browser.title
                  : (browser?.topic ?? "Rabbit Hole")}
              </span>
              {browser?.loading === true && (
                <Loader2Icon className="text-muted-foreground ml-auto size-3 shrink-0 animate-spin" />
              )}
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-1 pb-2">
              <span className="text-muted-foreground hidden items-center gap-1 pr-1 text-[10px] md:flex">
                <SparklesIcon className="size-3" />
                {visits.length} pages
              </span>
              {phase === "live" ? (
                <Button
                  aria-label="Hide Rabbit Hole window"
                  onClick={hideWindow}
                  size="icon-sm"
                  title="Hide window — the session keeps running in chat"
                  variant="ghost"
                >
                  <EyeOffIcon aria-hidden="true" />
                </Button>
              ) : null}
              <Button
                aria-label={expanded ? "Restore window size" : "Expand window"}
                onClick={() => {
                  setExpanded((current) => !current);
                }}
                size="icon-sm"
                variant="ghost"
              >
                {expanded ? <Minimize2Icon /> : <Maximize2Icon />}
              </Button>
              <Button
                aria-label={
                  phase === "wrapup" || phase === "error"
                    ? "Close"
                    : "End session"
                }
                onClick={() => {
                  if (phase === "wrapup" || phase === "error") {
                    onClose();
                    return;
                  }
                  if (phase === "ending") {
                    // The digest is already running; there is nothing to undo.
                    return;
                  }
                  // Ending digests and freezes the session — ask first.
                  setIsConfirmingEnd((current) => !current);
                }}
                ref={endSessionRef}
                size="icon-sm"
                variant="ghost"
              >
                <XIcon />
              </Button>
            </div>
          </div>

          <div className="bg-background border-border/70 flex min-h-11 items-center gap-1.5 border-t px-3 py-1.5">
            {phase === "live" ? (
              <>
                <Button
                  aria-label="Back"
                  disabled={navigation.index <= 0}
                  onClick={goBack}
                  size="icon-sm"
                  variant="ghost"
                >
                  <ArrowLeftIcon />
                </Button>
                <Button
                  aria-label="Forward"
                  disabled={navigation.index >= navigation.urls.length - 1}
                  onClick={goForward}
                  size="icon-sm"
                  variant="ghost"
                >
                  <ArrowRightIcon />
                </Button>
                <Button
                  aria-label="Reload"
                  onClick={reload}
                  size="icon-sm"
                  variant="ghost"
                >
                  <RotateCwIcon
                    className={
                      browser?.loading === true ? "animate-spin" : undefined
                    }
                  />
                </Button>
                <form
                  className="relative min-w-0 flex-1"
                  onSubmit={submitAddress}
                >
                  <GlobeIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2" />
                  <Input
                    aria-label="Address"
                    className="bg-muted/40 h-8 w-full rounded-full pr-3 pl-8 text-xs"
                    onBlur={() => {
                      setAddressDraft(null);
                    }}
                    onChange={(event) => {
                      setAddressDraft(event.target.value);
                    }}
                    placeholder="Search or enter a URL"
                    ref={addressInputRef}
                    spellCheck={false}
                    value={address}
                  />
                </form>
                <Button
                  aria-label="Highlight selection"
                  onClick={() => {
                    void captureHighlight();
                  }}
                  size="icon-sm"
                  variant="ghost"
                >
                  <HighlighterIcon />
                </Button>
              </>
            ) : (
              <div className="text-muted-foreground flex items-center gap-2 text-[11px]">
                <RabbitIcon className="size-3.5" />
                <span>{chromeStatusLabel(phase)}</span>
              </div>
            )}
          </div>
        </header>

        {liveUpdatesPaused && phase === "live" ? (
          <div className="border-warning/30 bg-warning/10 flex shrink-0 items-center gap-2 border-b px-3.5 py-2">
            <TriangleAlertIcon
              aria-hidden="true"
              className="text-warning size-3.5 shrink-0"
            />
            <p className="text-xs leading-relaxed">
              Live updates paused — re-open the Rabbit Hole to reconnect.
            </p>
          </div>
        ) : null}

        {phase === "wrapup" && endPayload !== null ? (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-none">
            <div className="mx-auto w-full max-w-3xl space-y-5 p-5 sm:p-8">
              <div className="space-y-1">
                <p className="section-label flex items-center gap-1.5">
                  <RabbitIcon className="size-3.5" />
                  Session digested
                </p>
                <h2 className="text-[24px] leading-tight font-semibold">
                  {endedState}
                </h2>
                {stats !== undefined && (
                  <p className="text-muted-foreground text-xs">
                    {stats.pages} pages ·{" "}
                    {formatRabbitHoleDuration(stats.durationMs)} · {stats.notes}{" "}
                    notes · {stats.highlights} highlights · {stats.media} media
                  </p>
                )}
              </div>

              <div className="surface-card p-4 text-[14px] leading-7 sm:p-5">
                <MessageResponse>{endPayload.digest}</MessageResponse>
              </div>

              <div className="space-y-2">
                <label
                  className="text-sm font-medium"
                  htmlFor="rabbit-hole-takeaways"
                >
                  What mattered most to you?
                </label>
                <p className="text-muted-foreground text-xs">
                  Optional. These takeaways steer the recap or course toward
                  what you actually care about.
                </p>
                <Textarea
                  className="min-h-20"
                  id="rabbit-hole-takeaways"
                  onChange={(event) => {
                    setTakeaways(event.target.value);
                  }}
                  placeholder="e.g. focus on the scheduler comparison, skip the history section"
                  value={takeaways}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => chooseTarget("recap")}>
                  <NotebookPenIcon data-icon="inline-start" />
                  Recap notes
                </Button>
                <Button
                  onClick={() => chooseTarget("course")}
                  variant="secondary"
                >
                  <BookOpenIcon data-icon="inline-start" />
                  Build a course
                </Button>
                <Button
                  className="ml-auto"
                  disabled={isDiscarding}
                  onClick={() => {
                    void discard();
                  }}
                  variant="ghost"
                >
                  {isDiscarding ? "Discarding…" : "Discard session"}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            {/* Browser stage */}
            <div className="relative min-h-0 flex-1 bg-white">
              {iframeUrl === null ? (
                <output
                  aria-live="polite"
                  className="absolute inset-0 flex items-center justify-center bg-black/90 p-6"
                >
                  <span className="block w-full max-w-md space-y-3 text-center">
                    <span className="mx-auto flex size-10 items-center justify-center rounded-full bg-white/10 text-white">
                      {phase === "loading" ? (
                        <Loader2Icon className="size-5 animate-spin" />
                      ) : (
                        <RabbitIcon className="size-5" />
                      )}
                    </span>
                    <span className="block text-sm font-medium text-white">
                      {phase === "loading"
                        ? "Opening the Rabbit Hole…"
                        : "The Rabbit Hole is open"}
                    </span>
                    <span className="block text-xs text-white/70">
                      {phase === "loading"
                        ? "Preparing a tracked, disposable browser session."
                        : "Type a URL or a search above, or paste a link. Everything you visit is captured for the digest."}
                    </span>
                  </span>
                </output>
              ) : (
                <iframe
                  allow="autoplay; clipboard-read; clipboard-write; fullscreen"
                  className="h-full w-full border-0 bg-white"
                  ref={iframeRef}
                  referrerPolicy="same-origin"
                  sandbox={
                    loopbackFrameOrigin() === null
                      ? SANDBOX_BASE
                      : `allow-same-origin ${SANDBOX_BASE}`
                  }
                  src={iframeUrl}
                  title="Rabbit Hole browser"
                />
              )}

              {!frameReady && iframeUrl !== null && phase !== "error" && (
                <output
                  aria-live="polite"
                  className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/40 text-center text-white"
                >
                  <Loader2Icon className="size-6 animate-spin" />
                  <span className="text-xs">Connecting to the page…</span>
                </output>
              )}

              {phase === "ending" && (
                <output
                  aria-live="polite"
                  className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-white"
                >
                  <Loader2Icon className="size-6 animate-spin" />
                  <span className="text-xs">Digesting the trail…</span>
                </output>
              )}
              {phase === "error" && (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 p-6 text-center text-white"
                  role="alert"
                >
                  <TriangleAlertIcon className="size-6 text-amber-300" />
                  <p className="max-w-sm text-xs">{errorMessage}</p>
                  <div className="flex gap-2">
                    <Button
                      onClick={() => {
                        if (errorSourceRef.current === "load") {
                          setPhase("loading");
                          setLoadAttempt((current) => current + 1);
                          return;
                        }
                        void finish();
                      }}
                      size="sm"
                      variant="secondary"
                    >
                      Try again
                    </Button>
                    <Button
                      disabled={isDiscarding}
                      onClick={() => {
                        void discard();
                      }}
                      size="sm"
                      variant="ghost"
                    >
                      {isDiscarding ? "Discarding…" : "Close"}
                    </Button>
                  </div>
                </div>
              )}

              {isConfirmingEnd && (phase === "live" || phase === "loading") ? (
                <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 p-6">
                  <div
                    aria-describedby="rabbit-hole-end-confirm-description"
                    aria-labelledby="rabbit-hole-end-confirm-title"
                    aria-modal="true"
                    className="bg-background text-foreground w-full max-w-sm rounded-xl border p-5 shadow-2xl"
                    ref={endConfirmationRef}
                    role="alertdialog"
                  >
                    <p
                      className="text-sm font-semibold"
                      id="rabbit-hole-end-confirm-title"
                    >
                      End this session?
                    </p>
                    <p
                      className="text-muted-foreground mt-1.5 text-xs leading-relaxed"
                      id="rabbit-hole-end-confirm-description"
                    >
                      The Director will digest the pages you visited into a
                      recap. You can keep browsing if you&apos;re not done.
                    </p>
                    <div className="mt-4 flex justify-end gap-2">
                      <Button
                        onClick={cancelEndConfirmation}
                        ref={keepBrowsingRef}
                        size="sm"
                        variant="outline"
                      >
                        Keep browsing
                      </Button>
                      <Button
                        onClick={() => {
                          setIsConfirmingEnd(false);
                          void finish();
                        }}
                        size="sm"
                      >
                        End and digest
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Director sidebar */}
            <aside className="border-border flex max-h-[42%] w-full shrink-0 flex-col border-t lg:max-h-none lg:w-[336px] lg:border-t-0 lg:border-l">
              <div className="flex shrink-0 items-center justify-between px-3 pt-3 pb-1">
                <p className="text-[11px] font-medium tracking-[0.08em] uppercase">
                  Director notes
                </p>
                <span className="text-muted-foreground text-[10px]">
                  {notes.length + pendingNotes.length} pinned
                </span>
              </div>
              <div className="flex shrink-0 gap-1.5 px-3 pb-2">
                <Input
                  aria-label="Add a note"
                  className="h-8 text-xs"
                  maxLength={1000}
                  onChange={(event) => {
                    setNoteText(event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void submitNote();
                    }
                  }}
                  placeholder="Tell Curio what to keep…"
                  value={noteText}
                />
                <Button
                  aria-label="Save note"
                  disabled={notePending || noteText.trim() === ""}
                  onClick={() => {
                    void submitNote();
                  }}
                  size="icon-sm"
                >
                  {notePending ? (
                    <Loader2Icon className="animate-spin" />
                  ) : (
                    <SendIcon />
                  )}
                </Button>
              </div>

              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-none px-3 pb-2">
                {notes.length === 0 && pendingNotes.length === 0 ? (
                  <p className="text-muted-foreground text-[11px] leading-relaxed">
                    Notes are pinned to the page you are looking at and weighted
                    in the digest. They are private to this session.
                  </p>
                ) : (
                  <>
                    {notes.map((note) => (
                      <div
                        className="bg-muted/40 rounded-lg border p-2"
                        key={note.id}
                      >
                        <p className="text-xs leading-snug">{note.text}</p>
                        {note.reply !== undefined && note.reply !== "" && (
                          <p className="text-muted-foreground mt-1 text-[11px] leading-snug">
                            <span className="text-foreground font-medium">
                              Curio:
                            </span>{" "}
                            {note.reply}
                          </p>
                        )}
                        <p className="text-muted-foreground mt-1 truncate text-[10px]">
                          {rabbitHoleHost(note.url)}
                        </p>
                      </div>
                    ))}
                    {pendingNotes.map((pending) => (
                      <div
                        className="bg-muted/40 rounded-lg border border-dashed p-2"
                        key={pending.id}
                      >
                        <p className="text-xs leading-snug">{pending.text}</p>
                        <p className="text-muted-foreground mt-1 flex items-center gap-1.5 text-[11px] leading-snug">
                          <Loader2Icon
                            aria-hidden="true"
                            className="size-3 animate-spin"
                          />
                          Director is reading…
                        </p>
                        <p className="text-muted-foreground mt-1 truncate text-[10px]">
                          {rabbitHoleHost(pending.url)}
                        </p>
                      </div>
                    ))}
                  </>
                )}
              </div>

              <div className="border-border shrink-0 border-t">
                <div className="flex items-center justify-between px-3 pt-2 pb-1">
                  <p className="text-[11px] font-medium tracking-[0.08em] uppercase">
                    Trail
                  </p>
                  <span className="text-muted-foreground text-[10px]">
                    {visits.length}
                  </span>
                </div>
                <div className="max-h-44 overflow-y-auto overscroll-none px-2 pb-2">
                  {visits.length === 0 ? (
                    <p className="text-muted-foreground px-1 pb-1 text-[11px]">
                      Pages appear here as you browse.
                    </p>
                  ) : (
                    visits.map((visit) => (
                      <button
                        className={cn(
                          "hover:bg-muted/60 flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left",
                          visit.url === currentUrl && "bg-muted"
                        )}
                        key={visit.id}
                        onClick={() => {
                          navigate(visit.url);
                        }}
                        type="button"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[11px] font-medium">
                            {visit.title === ""
                              ? rabbitHoleHost(visit.url)
                              : visit.title}
                          </span>
                          <span className="text-muted-foreground block truncate text-[10px]">
                            {rabbitHoleHost(visit.url)}
                          </span>
                        </span>
                        <span className="text-muted-foreground shrink-0 pt-0.5 font-mono text-[10px]">
                          {formatRabbitHoleDuration(visit.dwellMs)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>

              {highlights.length > 0 && (
                <div className="border-border max-h-40 shrink-0 overflow-y-auto overscroll-none border-t px-3 py-2">
                  <p className="text-muted-foreground mb-1 text-[11px] font-medium tracking-[0.08em] uppercase">
                    Highlights
                  </p>
                  <ul className="space-y-1.5">
                    {highlights.map((highlight) => (
                      <li
                        className="border-l-2 pl-2 text-[11px] leading-snug"
                        key={highlight.id}
                      >
                        “{highlight.quote}”
                        <span className="text-muted-foreground block text-[10px]">
                          {rabbitHoleHost(highlight.url)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </aside>
          </div>
        )}
      </dialog>
    </div>
  );
}
