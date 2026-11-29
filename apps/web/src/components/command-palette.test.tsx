import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommandPalette } from "@/components/command-palette";
import { markChatIdle, markChatStreaming } from "@/utils/chat-runtime";

const CHATS_CACHE_KEY = ["test", "chats"];

// Mutable test state, hoisted so the module factories can read it.
const { testState } = vi.hoisted(() => ({
  testState: {
    pathname: "/",
    session: null as {
      user: { id: string; name: string; email: string };
    } | null,
  },
}));
const { navigateMock, setThemeMock, signOutMock } = vi.hoisted(() => ({
  navigateMock: vi.fn(),
  setThemeMock: vi.fn(),
  signOutMock: vi.fn(),
}));
const { trpcStub, trpcClientStub } = vi.hoisted(() => {
  const CHATS_QUERY_KEY = ["test", "chats"] as const;
  const COURSES_QUERY_KEY = ["test", "courses"] as const;
  const stubApi = {
    chats: {
      get: {
        queryOptions: (input: { chatId: string }) => ({
          queryFn: () => Promise.resolve({ messages: [], summary: null }),
          queryKey: ["test", "chat", input.chatId],
        }),
      },
      list: {
        queryKey: () => CHATS_QUERY_KEY,
        queryOptions: () => ({
          queryFn: () =>
            Promise.resolve([
              { id: "chat-existing", title: "Recursion, explained" },
            ]),
          queryKey: CHATS_QUERY_KEY,
        }),
      },
    },
    courses: {
      get: {
        queryOptions: (input: { courseId: string }) => ({
          queryFn: () => Promise.resolve(null),
          queryKey: ["test", "course", input.courseId],
        }),
      },
      list: {
        queryKey: () => COURSES_QUERY_KEY,
        queryOptions: () => ({
          queryFn: () => Promise.resolve([]),
          queryKey: COURSES_QUERY_KEY,
        }),
      },
      listBadges: {
        queryOptions: () => ({
          queryFn: () => Promise.resolve([]),
          queryKey: ["test", "badges"],
        }),
      },
    },
  };
  const stubClient = {
    chats: {
      remove: { mutate: vi.fn(() => Promise.resolve(null)) },
    },
  };
  return { trpcStub: stubApi, trpcClientStub: stubClient };
});

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signOut: signOutMock,
    useSession: () => ({
      data: testState.session,
      isPending: false,
    }),
  },
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  // The factory only spreads the real module and overrides two hooks, so a
  // loose record shape is the honest typing at this test boundary.
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    useNavigate: () => navigateMock,
    useRouterState: ({
      select,
    }: {
      select?: (state: { location: { pathname: string } }) => unknown;
    }) => select?.({ location: { pathname: testState.pathname } }),
  };
});

vi.mock("next-themes", () => ({
  useTheme: () => ({
    resolvedTheme: "dark",
    setTheme: setThemeMock,
  }),
}));

vi.mock("@/utils/trpc", () => ({
  useTRPC: () => trpcStub,
  useTRPCClient: () => trpcClientStub,
}));

const SIGNED_IN_SESSION = {
  user: {
    id: "user-1",
    name: "Ada Lovelace",
    email: "ada@example.com",
  },
};

const paletteQueryClients: QueryClient[] = [];

function renderPalette(open: boolean): HTMLElement {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  paletteQueryClients.push(queryClient);
  return render(
    <QueryClientProvider client={queryClient}>
      <CommandPalette open={open} onOpenChange={vi.fn()} />
    </QueryClientProvider>
  ).container;
}

describe("CommandPalette", () => {
  beforeEach(() => {
    window.localStorage.clear();
    testState.pathname = "/";
    testState.session = SIGNED_IN_SESSION;
    navigateMock.mockClear();
    signOutMock.mockClear();
    trpcClientStub.chats.remove.mutate.mockClear();
  });

  afterEach(() => {
    cleanup();
    markChatIdle("chat-streaming");
    for (const queryClient of paletteQueryClients) {
      void queryClient.clear();
    }
    paletteQueryClients.length = 0;
  });

  it("shows the narration toggle", () => {
    renderPalette(true);
    expect(screen.getByText("Turn narration on")).toBeTruthy();
  });

  it("shows sign out only when signed in", () => {
    renderPalette(true);
    expect(screen.getByText("Sign out")).toBeTruthy();

    cleanup();
    testState.session = null;
    renderPalette(true);
    expect(screen.queryByText("Sign out")).toBeNull();
  });

  it("offers deleting the chat only inside a conversation", () => {
    testState.pathname = "/chat/chat-existing";
    renderPalette(true);
    expect(screen.getByText("Delete this chat")).toBeTruthy();

    cleanup();
    testState.pathname = "/chat";
    renderPalette(true);
    expect(screen.queryByText("Delete this chat")).toBeNull();
  });

  it("offers stopping a run only while one is streaming", () => {
    markChatStreaming("chat-streaming", "Photosynthesis");
    renderPalette(true);
    expect(screen.getByText("Stop generating")).toBeTruthy();

    cleanup();
    markChatIdle("chat-streaming");
    renderPalette(true);
    expect(screen.queryByText("Stop generating")).toBeNull();
  });

  it("signs out through the auth client", () => {
    renderPalette(true);
    screen.getByText("Sign out").click();

    expect(signOutMock).toHaveBeenCalledTimes(1);
  });

  it("asks for confirmation and deletes the current chat", async () => {
    testState.pathname = "/chat/chat-existing";
    renderPalette(true);

    screen.getByText("Delete this chat").click();
    await waitFor(() => {
      expect(screen.getByRole("alertdialog")).toBeTruthy();
    });

    await waitFor(() => {
      screen.getByText("Delete chat", { selector: "button" }).click();
    });

    await waitFor(() => {
      expect(trpcClientStub.chats.remove.mutate).toHaveBeenCalledWith({
        chatId: "chat-existing",
      });
    });
  });

  it("prefetches the chats list when it opens, not before", async () => {
    const container = renderPalette(false);
    const idleClient = paletteQueryClients.at(-1);
    expect(idleClient?.getQueryData(CHATS_CACHE_KEY)).toBeUndefined();
    expect(container).toBeTruthy();

    cleanup();
    renderPalette(true);

    await waitFor(() => {
      const openClient = paletteQueryClients.at(-1);
      expect(openClient?.getQueryData(CHATS_CACHE_KEY)).toEqual([
        { id: "chat-existing", title: "Recursion, explained" },
      ]);
    });
  });
});
