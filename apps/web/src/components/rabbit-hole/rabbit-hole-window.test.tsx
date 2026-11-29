import type {
  RabbitHoleNote,
  RabbitHoleState,
} from "@curio/api/infrastructure/rabbit-hole/types";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RabbitHoleWindow } from "./rabbit-hole-window";

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
  },
}));

const SESSION_ID = "rh_test";

type StreamListener = () => void;

/** jsdom has no EventSource: this stand-in keeps the listener registry so a
 * test can fire stream events and flip readyState the way the browser does. */
class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];

  readonly url: string;
  readyState = FakeEventSource.OPEN;
  private readonly listeners = new Map<string, Set<StreamListener>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: StreamListener): void {
    const listeners = this.listeners.get(type) ?? new Set<StreamListener>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: StreamListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  close(): void {
    this.readyState = FakeEventSource.CLOSED;
  }

  /** Fires every listener registered for `type`, with no event payload. */
  emit(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener();
    }
  }
}

function makeState(overrides: Partial<RabbitHoleState> = {}): RabbitHoleState {
  return {
    id: SESSION_ID,
    chatId: "chat_1",
    topic: "Scheduling deep dive",
    status: "ready",
    url: "https://example.com/start",
    title: "Example start",
    loading: false,
    canGoBack: false,
    canGoForward: false,
    viewport: { width: 1280, height: 800 },
    startedAt: Date.now(),
    endedAt: null,
    proxyToken: "token-1",
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

const END_PAYLOAD = {
  digest: "A deterministic digest of the trail.",
  sourceDigest: "pages=1 notes=1",
  pages: [],
  stats: {
    pages: 1,
    notes: 1,
    highlights: 0,
    media: 0,
    durationMs: 1000,
  },
  topic: "Scheduling deep dive",
};

/** Per-test overrides for the note and end routes. */
interface FetchRoutes {
  note?: () => Promise<Response>;
  end?: () => Promise<Response>;
}

let routes: FetchRoutes = {};

const fetchMock = vi.fn((input: RequestInfo | URL): Promise<Response> => {
  const url = typeof input === "string" ? input : input.toString();
  if (url.endsWith("/note")) {
    return routes.note?.() ?? Promise.resolve(jsonResponse({}, 500));
  }
  if (url.endsWith("/end")) {
    return routes.end?.() ?? Promise.resolve(jsonResponse({}, 500));
  }
  // The session snapshot (and anything else) answers with a live session.
  return Promise.resolve(
    jsonResponse({
      highlights: [],
      notes: [],
      state: makeState(),
      visits: [],
    })
  );
});

function endedFetchCalls(): string[] {
  return fetchMock.mock.calls
    .map(([input]) => (typeof input === "string" ? input : input.toString()))
    .filter((url) => url.endsWith("/end"));
}

function renderWindow({
  onClose = vi.fn(),
  onSendPrompt = vi.fn(),
}: {
  onClose?: () => void;
  onSendPrompt?: (prompt: string) => void;
} = {}) {
  render(
    <RabbitHoleWindow
      onClose={onClose}
      onSendPrompt={onSendPrompt}
      sessionId={SESSION_ID}
    />
  );
  return { onClose, onSendPrompt };
}

async function renderLiveWindow(options?: {
  onClose?: () => void;
  onSendPrompt?: (prompt: string) => void;
}) {
  const handles = renderWindow(options);
  await waitFor(() => {
    expect(screen.getByLabelText("Address")).toBeTruthy();
  });
  return handles;
}

beforeEach(() => {
  vi.clearAllMocks();
  routes = {};
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Rabbit Hole window as a real modal", () => {
  it("moves focus into the omnibox once browsing is live", async () => {
    await renderLiveWindow();

    await waitFor(() => {
      expect(screen.getByLabelText("Address")).toHaveFocus();
    });
  });

  it("wraps Tab from the last control back to the first", async () => {
    await renderLiveWindow();

    // With a note drafted, the "Save note" button is enabled and is the
    // last control in the window; the first enabled control is Reload
    // (Back and Forward are disabled with no history yet).
    fireEvent.change(screen.getByPlaceholderText("Tell Curio what to keep…"), {
      target: { value: "a note in progress" },
    });
    screen.getByLabelText("Save note").focus();
    fireEvent.keyDown(window, { key: "Tab" });

    expect(screen.getByLabelText("Reload")).toHaveFocus();
  });

  it("pulls focus back after it escaped to the body", async () => {
    await renderLiveWindow();

    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(window, { key: "Tab" });

    expect(screen.getByLabelText("Reload")).toHaveFocus();
  });

  it("Escape hides a live session without ending it", async () => {
    const { onClose } = await renderLiveWindow();

    fireEvent.keyDown(window, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(endedFetchCalls()).toHaveLength(0);
  });

  it("hides from the header affordance without ending the session", async () => {
    const { onClose } = await renderLiveWindow();

    fireEvent.click(
      screen.getByRole("button", { name: "Hide Rabbit Hole window" })
    );

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(endedFetchCalls()).toHaveLength(0);
  });

  it("asks before ending, and a declined confirm keeps the session live", async () => {
    await renderLiveWindow();

    fireEvent.click(screen.getByRole("button", { name: "End session" }));

    expect(screen.getByText("End this session?")).toBeTruthy();
    expect(endedFetchCalls()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Keep browsing" }));

    expect(screen.queryByText("End this session?")).toBeNull();
    expect(endedFetchCalls()).toHaveLength(0);
  });

  it("Escape cancels an open end confirmation instead of hiding the window", async () => {
    const { onClose } = await renderLiveWindow();

    fireEvent.click(screen.getByRole("button", { name: "End session" }));
    fireEvent.keyDown(window, { key: "Escape" });

    expect(screen.queryByText("End this session?")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(endedFetchCalls()).toHaveLength(0);
  });

  it("ends and digests only from the confirmation's button", async () => {
    routes.end = () => Promise.resolve(jsonResponse(END_PAYLOAD));
    await renderLiveWindow();

    fireEvent.click(screen.getByRole("button", { name: "End session" }));
    fireEvent.click(screen.getByRole("button", { name: "End and digest" }));

    await waitFor(() => {
      expect(screen.getByText("Session digested")).toBeTruthy();
    });
    expect(endedFetchCalls()).toHaveLength(1);
  });
});

describe("optimistic note pinning", () => {
  const NOTE_TEXT = "Keep the scheduler comparison table";

  function realNote(): RabbitHoleNote {
    return {
      id: "note_1",
      text: NOTE_TEXT,
      url: "https://example.com/start",
      title: "Example start",
      at: Date.now(),
      reply: "Good find — weighting it in the digest.",
    };
  }

  async function pinNote(): Promise<void> {
    const input = screen.getByPlaceholderText("Tell Curio what to keep…");
    fireEvent.change(input, { target: { value: NOTE_TEXT } });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(() => {
      expect(screen.getByText("Director is reading…")).toBeTruthy();
    });
  }

  it("shows the note immediately, then patches the acknowledgement in", async () => {
    let resolveNote: ((response: Response) => void) | undefined;
    routes.note = () =>
      // oxlint-disable-next-line promise/avoid-new -- a controllable deferred is the only way to observe the optimistic window between send and server reply
      new Promise<Response>((resolve) => {
        resolveNote = resolve;
      });
    await renderLiveWindow();

    await pinNote();
    expect(screen.getByText(NOTE_TEXT)).toBeTruthy();
    expect(screen.queryByText("Curio:")).toBeNull();

    resolveNote?.(jsonResponse({ note: realNote() }));

    await waitFor(() => {
      expect(
        screen.getByText("Good find — weighting it in the digest.")
      ).toBeTruthy();
    });
    expect(screen.queryByText("Director is reading…")).toBeNull();
    expect(
      screen.getByPlaceholderText<HTMLInputElement>("Tell Curio what to keep…")
        .value
    ).toBe("");
  });

  it("puts the text back in the input when the save fails", async () => {
    routes.note = () => Promise.resolve(jsonResponse({}, 500));
    await renderLiveWindow();

    await pinNote();

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't save the note — try again"
      );
    });
    expect(screen.queryByText(NOTE_TEXT)).toBeNull();
    expect(screen.queryByText("Director is reading…")).toBeNull();
    expect(
      screen.getByPlaceholderText<HTMLInputElement>("Tell Curio what to keep…")
        .value
    ).toBe(NOTE_TEXT);
  });
});

describe("live update stream failures", () => {
  it("shows a non-blocking notice once the stream closes for good", async () => {
    await renderLiveWindow();

    const stream = FakeEventSource.instances.at(-1);
    expect(stream).toBeDefined();
    stream?.close();
    stream?.emit("error");

    await waitFor(() => {
      expect(
        screen.getByText(
          "Live updates paused — re-open the Rabbit Hole to reconnect."
        )
      ).toBeTruthy();
    });
  });

  it("stays quiet while the stream is still retrying", async () => {
    await renderLiveWindow();

    const stream = FakeEventSource.instances.at(-1);
    // readyState stays CONNECTING/OPEN: the browser retries on its own.
    stream?.emit("error");

    expect(
      screen.queryByText(
        "Live updates paused — re-open the Rabbit Hole to reconnect."
      )
    ).toBeNull();
  });
});

describe("address bar focus", () => {
  it("keeps focus in the omnibox after submitting an address", async () => {
    await renderLiveWindow();

    const omnibox = screen.getByLabelText<HTMLInputElement>("Address");
    fireEvent.change(omnibox, {
      target: { value: "https://example.com/next" },
    });
    // The input is controlled: wait until the committed render shows the
    // draft before submitting, so the form's handler cannot run against the
    // pre-change closure under CPU contention.
    await waitFor(() => {
      const current = screen.getByLabelText<HTMLInputElement>("Address");
      expect(current.value).toBe("https://example.com/next");
    });
    fireEvent.submit(
      screen.getByLabelText("Address").closest("form") as HTMLFormElement
    );

    // The focus contract is immediate. The optimistic URL commits with the
    // next render, and the bar sits behind the live phase, so it can be
    // remounted — query it fresh instead of holding the old node.
    expect(screen.getByLabelText("Address")).toHaveFocus();
    await waitFor(
      () => {
        const current = screen.getByLabelText<HTMLInputElement>("Address");
        expect(current.value).toBe("https://example.com/next");
      },
      { timeout: 4000 }
    );
    expect(screen.getByLabelText("Address")).toHaveFocus();
  }, 15_000);
});
