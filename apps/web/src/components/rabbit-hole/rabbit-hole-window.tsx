import {
  rabbitHoleNotesEventSchema,
  rabbitHoleStateSchema,
  rabbitHoleTrackerMessageSchema,
  rabbitHoleVisitsEventSchema,
} from "@curio/api/domain/rabbit-hole";
import type {
  RabbitHoleEndPayload,
  RabbitHoleHighlight,
  RabbitHoleNote,
  RabbitHoleState,
  RabbitHoleVisit,
} from "@curio/api/domain/rabbit-hole";
import { buildRabbitHoleFollowUpPrompt } from "@curio/api/domain/rabbit-hole-digest";
import {
  buildProxyUrl,
  proxyBasePath,
} from "@curio/api/domain/rabbit-hole-proxy-url";
import {
  formatRabbitHoleDuration,
  normalizeRabbitHoleUrl,
  rabbitHoleHost,
} from "@curio/api/domain/rabbit-hole-url";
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
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import type { SyntheticEvent } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { MessageResponse } from "@/components/lazy-markdown";
import {
  addRabbitHoleHighlight,
  discardRabbitHoleSession,
  endRabbitHoleSession,
  forgetRabbitHoleSession,
  loadRabbitHoleSnapshot,
  saveRabbitHoleNote,
  trackRabbitHole,
} from "@/utils/rabbit-hole-client";
import { trapTabKey } from "@/utils/rabbit-hole-focus";

type Phase = "loading" | "live" | "ending" | "wrapup" | "error";

function chromeStatusLabel(phase: Phase) {
  if (phase === "loading") {
    return "Opening Rabbit Hole…";
  }

  if (phase === "ending") {
    return "Digesting session…";
  }

  if (phase === "wrapup") {
    return "Session recap";
  }

  if (phase === "error") {
    return "Session unavailable";
  }

  return "Rabbit Hole";
}

function endSessionButtonLabel(phase: Phase) {
  if (phase === "wrapup" || phase === "error") {
    return "Close";
  }

  if (phase === "ending") {
    return "Digesting session";
  }

  return "End session";
}

interface NavigationState {
  readonly index: number;
  readonly urls: readonly string[];
}

interface PendingNote {
  readonly id: string;
  readonly text: string;
  readonly url: string;
}

interface RabbitHoleCommandExtra {
  readonly requestId?: string;
}

const MAX_NAVIGATION_ENTRIES = 50;

const SANDBOX_BASE =
  "allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock";

function loopbackFrameOrigin() {
  if (!("location" in globalThis)) {
    return null;
  }

  const { hostname, port, protocol } = globalThis.location;

  if (hostname !== "localhost" && hostname !== "127.0.0.1") {
    return null;
  }

  const alternateHost = hostname === "localhost" ? "127.0.0.1" : "localhost";

  return `${protocol}//${alternateHost}${port === "" ? "" : `:${port}`}`;
}

function toFrameUrl(proxyUrl: string) {
  const origin = loopbackFrameOrigin();

  return origin === null ? proxyUrl : `${origin}${proxyUrl}`;
}

function readEventJson(event: Event) {
  if (!(event instanceof MessageEvent)) {
    return null;
  }

  const rawData = z.string().safeParse(event.data);

  if (!rawData.success) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(rawData.data);

    return parsed;
  } catch (error: unknown) {
    console.warn("Ignoring malformed Rabbit Hole event", error);

    return null;
  }
}

function pushNavigation(current: NavigationState, url: string) {
  if (current.urls[current.index] === url) {
    return current;
  }

  const urls = current.urls.slice(0, current.index + 1);
  urls.push(url);
  const trimmed = urls.slice(-MAX_NAVIGATION_ENTRIES);

  return { index: trimmed.length - 1, urls: trimmed };
}

function syncNavigation(current: NavigationState, url: string) {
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
 * is the only side allowed to write the session.
 */
// oxlint-disable react-doctor/prefer-useReducer -- the overlay's session snapshot, stream and local UI state are updated from independent async sources
// oxlint-disable-next-line complexity, react-doctor/no-giant-component -- one dialog owns the proxied browser wiring; splitting it would thread a dozen refs through props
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
  const [pendingNotes, setPendingNotes] = useState<readonly PendingNote[]>([]);

  const [highlights, setHighlights] = useState<readonly RabbitHoleHighlight[]>(
    []
  );

  const [endPayload, setEndPayload] = useState<RabbitHoleEndPayload | null>(
    null
  );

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
  const navigationEpochRef = useRef(0);

  const [navigation, setNavigation] = useState<NavigationState>({
    index: -1,
    urls: [],
  });

  const [isConfirmingEnd, setIsConfirmingEnd] = useState(false);
  const [liveUpdatesPaused, setLiveUpdatesPaused] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const keepBrowsingRef = useRef<HTMLButtonElement | null>(null);
  const endConfirmationRef = useRef<HTMLDialogElement | null>(null);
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
    (
      command: "reload" | "capture-selection",
      extra: RabbitHoleCommandExtra = {}
    ) => {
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
      const result = await endRabbitHoleSession(sessionId);

      if (!result.ok) {
        finishGuardRef.current = false;
        setErrorMessage(
          result.status === 404
            ? "This Rabbit Hole has already been discarded."
            : "The session could not be digested."
        );
        setPhase("error");

        return;
      }

      setEndPayload(result.payload);
      setPhase("wrapup");
    } catch (error: unknown) {
      console.warn("Rabbit Hole end request failed", error);
      finishGuardRef.current = false;
      setErrorMessage("The session could not be digested.");
      setPhase("error");
    }
  }, [sessionId]);

  const finishSessionEvent = useEffectEvent(() => {
    void finish();
  });

  const hideWindow = useCallback(() => {
    onClose();
  }, [onClose]);

  const closeWindowEvent = useEffectEvent(() => {
    onClose();
  });

  const cancelEndConfirmation = useCallback(() => {
    setIsConfirmingEnd(false);
    endSessionRef.current?.focus();
  }, []);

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

  useEffect(() => {
    function onKeyDown(keyboardEvent: KeyboardEvent) {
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
          closeWindowEvent();

          return;
        }

        if (phase === "wrapup" || phase === "error") {
          closeWindowEvent();
        }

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
  }, [cancelEndConfirmation, isConfirmingEnd, phase]);

  useEffect(() => {
    if (
      phase !== "live" ||
      focusedAddressOnceRef.current ||
      !window.matchMedia("(min-width: 1024px)").matches
    ) {
      return;
    }

    focusedAddressOnceRef.current = true;
    addressInputRef.current?.focus();
  }, [phase]);

  useEffect(() => {
    if (isConfirmingEnd) {
      keepBrowsingRef.current?.focus();
    }
  }, [isConfirmingEnd]);

  useEffect(() => {
    let cancelled = false;
    const epochAtStart = navigationEpochRef.current;

    async function loadSession() {
      errorSourceRef.current = "load";

      try {
        const result = await loadRabbitHoleSnapshot(sessionId);

        if (!result.ok) {
          if (!cancelled) {
            setErrorMessage(
              result.status === 404
                ? "This Rabbit Hole has already been discarded."
                : "Could not load the session."
            );
            setPhase("error");
          }

          return;
        }

        const payload = result.snapshot;

        if (cancelled) {
          return;
        }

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
          finishSessionEvent();

          return;
        }

        if (!navigatedDuringLoad && payload.state.url !== "") {
          const base = proxyBasePath(sessionId, payload.state.proxyToken);
          setIframeUrl(toFrameUrl(buildProxyUrl(base, payload.state.url)));
          setNavigation({ index: 0, urls: [payload.state.url] });
        }

        setPhase("live");
      } catch (error: unknown) {
        console.warn("Rabbit Hole session load failed", error);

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
  }, [loadAttempt, sessionId]);

  useEffect(() => {
    const source = new EventSource(
      `/api/rabbit-hole/${encodeURIComponent(sessionId)}/stream`
    );

    const onState = (event: Event) => {
      const body = readEventJson(event);

      if (body === null) {
        return;
      }

      const parsed = rabbitHoleStateSchema.safeParse(body);

      if (parsed.success) {
        setBrowser(parsed.data);
      }
    };

    const onVisits = (event: Event) => {
      const body = readEventJson(event);

      if (body === null) {
        return;
      }

      const parsed = rabbitHoleVisitsEventSchema.safeParse(body);

      if (parsed.success) {
        setVisits(parsed.data.visits);
      }
    };

    const onNotes = (event: Event) => {
      const body = readEventJson(event);

      if (body === null) {
        return;
      }

      const parsed = rabbitHoleNotesEventSchema.safeParse(body);

      if (!parsed.success) {
        return;
      }

      setNotes(parsed.data.notes);
      setPendingNotes((current) =>
        current.filter(
          (pending) =>
            !parsed.data.notes.some((note) => note.text === pending.text)
        )
      );
    };

    const onEnded = () => {
      source.close();

      if (!finishGuardRef.current) {
        finishSessionEvent();
      }
    };

    const onStreamError = () => {
      if (source.readyState === EventSource.CLOSED) {
        setLiveUpdatesPaused(true);
      }
    };

    source.addEventListener("state", onState);
    source.addEventListener("visits", onVisits);
    source.addEventListener("notes", onNotes);
    source.addEventListener("ended", onEnded);
    source.addEventListener("error", onStreamError);

    return () => {
      source.removeEventListener("state", onState);
      source.removeEventListener("visits", onVisits);
      source.removeEventListener("notes", onNotes);
      source.removeEventListener("ended", onEnded);
      source.removeEventListener("error", onStreamError);
      source.close();
    };
  }, [sessionId]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frame = iframeRef.current;

      if (frame === null || event.source !== frame.contentWindow) {
        return;
      }

      const parsedMessage = rabbitHoleTrackerMessageSchema.safeParse(
        event.data
      );

      if (!parsedMessage.success) {
        return;
      }

      const { data } = parsedMessage;

      if (data.sessionId !== sessionId || data.token !== proxyToken) {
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

      const url = data.url ?? "";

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
                  data.title !== undefined && data.title !== ""
                    ? data.title
                    : current.title,
                url,
              }
        );
        void trackRabbitHole(sessionId, {
          kind: "page",
          media: data.media,
          scroll: data.scroll,
          text: data.text,
          title: data.title,
          url,
        });

        return;
      }

      if (data.event === "activity") {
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
                  data.title !== undefined && data.title !== ""
                    ? data.title
                    : current.title,
                url,
              }
        );
        void trackRabbitHole(sessionId, {
          kind: "activity",
          scroll: data.scroll,
          title: data.title,
          url,
        });
      }
    };

    if (proxyToken !== "") {
      window.addEventListener("message", onMessage);
    }

    return () => {
      window.removeEventListener("message", onMessage);
    };
  }, [proxyToken, sessionId]);

  useEffect(() => {
    let timer: number | undefined;

    if (iframeUrl !== null && !frameReady) {
      timer = window.setTimeout(() => {
        setFrameReady(true);
        setBrowser((current) =>
          current === null ? current : { ...current, loading: false }
        );
      }, 8000);
    }

    return () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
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
        setFrameReady(false);
        setBrowser((current) =>
          current === null ? current : { ...current, loading: true }
        );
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
    setAddressDraft(null);
    setBrowser((current) =>
      current === null ? current : { ...current, loading: true, url }
    );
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
    setAddressDraft(null);
    setBrowser((current) =>
      current === null ? current : { ...current, loading: true, url }
    );
    setIframeUrl(toFrameUrl(buildProxyUrl(basePath, url)));
  }, [basePath, navigation]);

  const reload = useCallback(() => {
    if (iframeUrl === null) {
      return;
    }

    setFrameReady(false);
    setAddressDraft(null);
    setBrowser((current) =>
      current === null ? current : { ...current, loading: true }
    );
    sendCommand("reload");
  }, [iframeUrl, sendCommand]);

  // oxlint-disable-next-line arrow-body-style -- the block owns the pending-request ref and its timeout
  const requestSelection = useCallback(async () => {
    // oxlint-disable-next-line promise/avoid-new -- a request/response pair with the sandboxed frame is inherently event-based
    return await new Promise<string>((resolve) => {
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

  const submitAddress = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    navigate(address);
    addressInputRef.current?.focus();
  };

  const submitNote = async () => {
    const text = noteText.trim();

    if (text === "" || notePending) {
      return;
    }

    const placeholderId = `pending_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2)}`;

    setPendingNotes((current) => [
      ...current,
      { id: placeholderId, text, url: currentUrl },
    ]);
    setNoteText("");
    setNotePending(true);

    const releasePlaceholder = () => {
      setPendingNotes((current) =>
        current.filter((pending) => pending.id !== placeholderId)
      );
    };

    try {
      const savedNote = await saveRabbitHoleNote(sessionId, text);

      releasePlaceholder();

      if (savedNote === null) {
        setNoteText((current) => (current === "" ? text : current));
        toast.error("Couldn't save the note — try again");
      } else {
        setNotes((current) =>
          current.some((note) => note.id === savedNote.id)
            ? current
            : [...current, savedNote]
        );
      }
    } catch (error: unknown) {
      console.warn("Rabbit Hole note request failed", error);
      releasePlaceholder();
      setNoteText((current) => (current === "" ? text : current));
      toast.error("Couldn't save the note — try again");
    }

    setNotePending(false);
  };

  const captureHighlight = async () => {
    const quote = await requestSelection();

    if (quote.trim() === "") {
      toast.info(
        "Drag across the text in the page first, then press Highlight."
      );

      return;
    }

    try {
      const result = await addRabbitHoleHighlight(sessionId, quote);

      if (!result.ok) {
        if (result.status === 422) {
          toast.info(
            "Drag across the text in the page first, then press Highlight."
          );
        } else {
          toast.error("Couldn't capture that highlight");
        }

        return;
      }

      setHighlights((current) => [...current, result.highlight]);
      toast.success("Highlight captured");
    } catch (error: unknown) {
      console.warn("Rabbit Hole highlight request failed", error);
      toast.error("Couldn't reach the page");
    }
  };

  const discard = useCallback(async () => {
    if (isDiscarding) {
      return;
    }

    setIsDiscarding(true);

    try {
      const discarded = await discardRabbitHoleSession(sessionId);

      if (!discarded) {
        setIsDiscarding(false);
        toast.error("Couldn't discard the session. Please try again.");

        return;
      }

      setIsDiscarding(false);
      onClose();
    } catch (error: unknown) {
      console.warn("Rabbit Hole discard request failed", error);
      setIsDiscarding(false);
      toast.error("Couldn't reach the session. Please try again.");
    }
  }, [isDiscarding, onClose, sessionId]);

  const chooseTarget = (target: "recap" | "course") => {
    if (endPayload === null) {
      return;
    }

    const prompt = buildRabbitHoleFollowUpPrompt({
      digest: endPayload.sourceDigest || endPayload.digest,
      takeaways,
      target,
    });

    void forgetRabbitHoleSession(sessionId);
    onSendPrompt(prompt);
    onClose();
  };

  const stats = endPayload?.stats;

  const endedState =
    (endPayload?.topic ?? browser?.topic ?? "").trim() || "Your Rabbit Hole";

  const endSessionLabel = endSessionButtonLabel(phase);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-2 backdrop-blur-sm sm:p-4">
      <dialog
        aria-label="Rabbit Hole"
        aria-modal="true"
        className={cn(
          "bg-background text-foreground border-border/80 relative m-0 flex w-full flex-col overflow-hidden border p-0 shadow-2xl shadow-black/20 transition-all duration-200",
          expanded
            ? "h-full max-h-screen max-w-none rounded-none"
            : "h-[88svh] max-h-[980px] max-w-[1540px] rounded-2xl"
        )}
        open
        ref={dialogRef}
        tabIndex={-1}
      >
        <header className="bg-muted/50 border-border/70 flex shrink-0 flex-col border-b">
          <div className="flex items-end gap-2 px-3 pt-2.5">
            <div className="bg-background border-border/70 flex max-w-[440px] min-w-0 flex-1 items-center gap-2 rounded-t-xl border border-b-0 px-3 py-2">
              <RabbitIcon className="text-foreground size-3.5 shrink-0" />
              <span className="text-foreground min-w-0 truncate text-sm font-medium">
                {browser?.title !== undefined && browser.title !== ""
                  ? browser.title
                  : (browser?.topic ?? "Rabbit Hole")}
              </span>
              {browser?.loading === true && (
                <Loader2Icon className="text-muted-foreground ml-auto size-3 shrink-0 animate-spin" />
              )}
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-1 pb-2">
              <span className="text-muted-foreground hidden items-center gap-1 pr-1 text-xs md:flex">
                <SparklesIcon className="size-3" />
                {visits.length} pages
              </span>
              {phase === "live" || phase === "loading" ? (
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
                aria-label={endSessionLabel}
                disabled={phase === "ending"}
                onClick={() => {
                  if (phase === "wrapup" || phase === "error") {
                    onClose();

                    return;
                  }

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
                  disabled={iframeUrl === null}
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
                    onBlur={() => {
                      setAddressDraft(null);
                    }}
                    onChange={(event) => {
                      setAddressDraft(event.target.value);
                    }}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        event.nativeEvent.isComposing
                      ) {
                        event.preventDefault();
                      }
                    }}
                    placeholder="Search or enter a URL"
                    ref={addressInputRef}
                    spellCheck={false}
                    value={address}
                    variant="pill"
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
              <div className="text-muted-foreground flex items-center gap-2 text-sm">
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
            <p className="text-sm leading-relaxed">
              Live updates paused — re-open the Rabbit Hole to reconnect.
            </p>
          </div>
        ) : null}

        {phase === "wrapup" && endPayload !== null ? (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-none">
            <div className="grid min-h-full place-items-center p-5 sm:p-8">
              <div className="w-full max-w-3xl space-y-5">
                <div className="space-y-1">
                  <p className="section-label flex items-center gap-1.5">
                    <RabbitIcon aria-hidden="true" className="size-3.5" />
                    Session digested
                  </p>
                  <h2 className="page-title break-words">{endedState}</h2>
                  {stats !== undefined && (
                    <p className="text-muted-foreground text-xs">
                      {stats.pages} pages ·{" "}
                      {formatRabbitHoleDuration(stats.durationMs)} ·{" "}
                      {stats.notes} notes · {stats.highlights} highlights ·{" "}
                      {stats.media} media
                    </p>
                  )}
                </div>

                <div className="surface-card min-w-0 p-4 text-base leading-7 break-words sm:p-5">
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
                  <Button
                    disabled={isDiscarding}
                    onClick={() => {
                      chooseTarget("recap");
                    }}
                  >
                    <NotebookPenIcon data-icon="inline-start" />
                    Recap notes
                  </Button>
                  <Button
                    disabled={isDiscarding}
                    onClick={() => {
                      chooseTarget("course");
                    }}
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
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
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
                    <span className="block text-base font-medium text-white">
                      {phase === "loading"
                        ? "Opening the Rabbit Hole…"
                        : "The Rabbit Hole is open"}
                    </span>
                    <span className="block text-sm text-white/70">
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
                  <span className="text-sm">Connecting to the page…</span>
                </output>
              )}

              {phase === "ending" && (
                <output
                  aria-live="polite"
                  className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-white"
                >
                  <Loader2Icon className="size-6 animate-spin" />
                  <span className="text-sm">Digesting the trail…</span>
                </output>
              )}
              {phase === "error" && (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 p-6 text-center text-white"
                  role="alert"
                >
                  <TriangleAlertIcon
                    aria-hidden="true"
                    className="text-warning size-6"
                  />
                  <p className="max-w-sm text-sm leading-relaxed break-words">
                    {errorMessage}
                  </p>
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
                      variant="secondary"
                    >
                      Try again
                    </Button>
                    <Button onClick={onClose} variant="ghost">
                      Close
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <aside className="border-border flex max-h-[42%] w-full shrink-0 flex-col overflow-y-auto overscroll-none border-t lg:max-h-none lg:w-[336px] lg:border-t-0 lg:border-l">
              <div className="flex shrink-0 items-center justify-between px-3 pt-3 pb-1">
                <h2 className="text-foreground text-base leading-snug font-semibold tracking-tight">
                  Director notes
                </h2>
                <span className="text-muted-foreground text-xs">
                  {notes.length + pendingNotes.length} pinned
                </span>
              </div>
              <div className="flex shrink-0 gap-1.5 px-3 pb-2">
                <Input
                  aria-label="Add a note"
                  maxLength={1000}
                  onChange={(event) => {
                    setNoteText(event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) {
                      return;
                    }

                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void submitNote();
                    }
                  }}
                  placeholder="Tell Curio what to keep…"
                  value={noteText}
                  variant="compact"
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

              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-none px-3 pb-2 max-lg:flex-none max-lg:overflow-visible lg:min-h-24">
                {notes.length === 0 && pendingNotes.length === 0 ? (
                  <p className="text-muted-foreground text-xs leading-relaxed">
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
                        <p className="text-sm leading-snug break-words">
                          {note.text}
                        </p>
                        {note.reply !== undefined && note.reply !== "" && (
                          <p className="text-muted-foreground mt-1 text-sm leading-snug break-words">
                            <span className="text-foreground font-medium">
                              Curio:
                            </span>{" "}
                            {note.reply}
                          </p>
                        )}
                        <p className="text-muted-foreground mt-1 truncate text-xs">
                          {rabbitHoleHost(note.url)}
                        </p>
                      </div>
                    ))}
                    {pendingNotes.map((pending) => (
                      <div
                        className="bg-muted/40 rounded-lg border border-dashed p-2"
                        key={pending.id}
                      >
                        <p className="text-sm leading-snug break-words">
                          {pending.text}
                        </p>
                        <p className="text-muted-foreground mt-1 flex items-center gap-1.5 text-xs leading-snug">
                          <Loader2Icon
                            aria-hidden="true"
                            className="size-3 animate-spin"
                          />
                          Director is reading…
                        </p>
                        <p className="text-muted-foreground mt-1 truncate text-xs">
                          {rabbitHoleHost(pending.url)}
                        </p>
                      </div>
                    ))}
                  </>
                )}
              </div>

              <div className="border-border shrink-0 border-t">
                <div className="flex items-center justify-between px-3 pt-2 pb-1">
                  <h2 className="text-foreground text-base leading-snug font-semibold tracking-tight">
                    Trail
                  </h2>
                  <span className="text-muted-foreground text-xs">
                    {visits.length}
                  </span>
                </div>
                <div className="max-h-44 overflow-y-auto overscroll-none px-2 pb-2 max-lg:max-h-none max-lg:overflow-visible">
                  {visits.length === 0 ? (
                    <p className="text-muted-foreground px-1 pb-1 text-xs">
                      Pages appear here as you browse.
                    </p>
                  ) : (
                    visits.map((visit) => (
                      <button
                        aria-current={
                          visit.url === currentUrl ? "page" : undefined
                        }
                        className={cn(
                          "hover:bg-muted/60 focus-visible:ring-ring flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left focus-visible:ring-2 focus-visible:outline-none",
                          visit.url === currentUrl && "bg-muted"
                        )}
                        key={visit.id}
                        onClick={() => {
                          navigate(visit.url);
                        }}
                        type="button"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">
                            {visit.title === ""
                              ? rabbitHoleHost(visit.url)
                              : visit.title}
                          </span>
                          <span className="text-muted-foreground block truncate text-xs">
                            {rabbitHoleHost(visit.url)}
                          </span>
                        </span>
                        <span className="text-muted-foreground shrink-0 pt-0.5 font-mono text-xs">
                          {formatRabbitHoleDuration(visit.dwellMs)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>

              {highlights.length > 0 && (
                <div className="border-border max-h-40 shrink-0 overflow-y-auto overscroll-none border-t px-3 py-2 max-lg:max-h-none max-lg:overflow-visible">
                  <h2 className="text-foreground mb-1 text-base leading-snug font-semibold tracking-tight">
                    Highlights
                  </h2>
                  <ul className="space-y-1.5">
                    {highlights.map((highlight) => (
                      <li
                        className="border-l-2 pl-2 text-sm leading-snug break-words"
                        key={highlight.id}
                      >
                        “{highlight.quote}”
                        <span className="text-muted-foreground block text-xs break-words">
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

        {isConfirmingEnd && (phase === "live" || phase === "loading") ? (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 p-6">
            <dialog
              aria-describedby="rabbit-hole-end-confirm-description"
              aria-labelledby="rabbit-hole-end-confirm-title"
              className="bg-background text-foreground static m-0 w-full max-w-sm rounded-xl border p-5 shadow-2xl"
              open
              ref={endConfirmationRef}
            >
              <h2
                className="text-lg leading-snug font-medium tracking-tight"
                id="rabbit-hole-end-confirm-title"
              >
                End this session?
              </h2>
              <p
                className="text-muted-foreground mt-1.5 text-sm leading-relaxed"
                id="rabbit-hole-end-confirm-description"
              >
                The Director will digest the pages you visited into a recap. You
                can keep browsing if you&apos;re not done.
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <Button
                  onClick={cancelEndConfirmation}
                  ref={keepBrowsingRef}
                  variant="outline"
                >
                  Keep browsing
                </Button>
                <Button
                  onClick={() => {
                    setIsConfirmingEnd(false);
                    void finish();
                  }}
                >
                  End and digest
                </Button>
              </div>
            </dialog>
          </div>
        ) : null}
      </dialog>
    </div>
  );
}

// oxlint-enable react-doctor/prefer-useReducer
