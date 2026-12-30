import { Dialog } from "@base-ui/react/dialog";
// oxlint-disable jsx-a11y/prefer-tag-over-role -- a command palette is a custom listbox/option surface by definition
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@curio/ui/components/alert-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BookOpenIcon,
  HouseIcon,
  LogOutIcon,
  MessageSquareIcon,
  MoonStarIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SquareIcon,
  SunIcon,
  Trash2Icon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent, ReactElement, ReactNode } from "react";
import { toast } from "sonner";

import { authClient } from "@/lib/auth-client";
import {
  forgetDeletedChat,
  getChatInstance,
  getStreamingChatsSnapshot,
  isViewingChat,
  markChatStopped,
  resetChatRuntime,
  requestNewChat,
  startEmptyChat,
  subscribeToChatActivity,
} from "@/utils/chat-runtime";
import {
  filterPaletteEntries,
  currentChatId,
  paletteGroupOrder,
} from "@/utils/command-palette";
import type { PaletteGroup } from "@/utils/command-palette";
import { logger } from "@/utils/logger";
import { playInteractionCue } from "@/utils/sound";
import { useTRPC, useTRPCClient } from "@/utils/trpc";
import { hasVoiceDownloadConsent } from "@/utils/voice-download-consent";
import {
  readVoicePreferences,
  saveVoicePreferences,
} from "@/utils/voice/voice-manager";

interface PaletteItem {
  readonly group: PaletteGroup;
  readonly hint?: string;
  readonly id: string;
  readonly icon: ReactNode;
  readonly keywords?: string;
  readonly label: string;
  readonly prefetch?: () => void;
  readonly run: () => void;
}

const PAGE_LINKS = [
  { icon: HouseIcon, label: "Home", to: "/" },
  { icon: MessageSquareIcon, label: "Director", to: "/chat" },
  { icon: BookOpenIcon, label: "Courses", to: "/courses" },
  { icon: SettingsIcon, label: "Settings", to: "/settings" },
] as const;

function isCurrentPage(to: string, pathname: string): boolean {
  if (to === "/") {
    return pathname === "/";
  }
  return pathname === to || pathname.startsWith(`${to}/`);
}

function Kbd({ children }: { children: ReactNode }): ReactElement {
  return (
    <kbd className="border-border bg-muted text-muted-foreground rounded border px-1 py-0.5 font-mono text-[10px] leading-none">
      {children}
    </kbd>
  );
}

async function settleAbortedRun(chatId: string): Promise<void> {
  try {
    const response = await fetch(
      `/api/chat/${encodeURIComponent(chatId)}/abort`,
      {
        credentials: "include",
        method: "POST",
      }
    );
    if (!response.ok && response.status !== 404) {
      logger.error(
        "Detached chat abort endpoint failed",
        chatId,
        response.status
      );
    }
  } catch {
    // The local stream is already stopped; a failed settle leaves the
    // durable run to finish or be recovered by the stale-run sweep.
    logger.warn("Could not settle detached chat run", chatId);
  }
}

/** Stops a detached run the same way the chat's own stop button does:
 * mark + stop the local stream, then tell the server to settle the run so
 * the partial transcript is persisted. */
function stopStreamingChat(chatId: string): void {
  markChatStopped(chatId);
  getChatInstance(chatId).stop();
  void settleAbortedRun(chatId);
}

function toggleNarration(): void {
  const preferences = readVoicePreferences();
  const enabled = !preferences.enabled;
  saveVoicePreferences({ ...preferences, enabled });
  if (!enabled) {
    toast.success("Narration off");
    return;
  }
  toast.success(
    hasVoiceDownloadConsent()
      ? "Narration on. Lessons will be spoken as they are generated."
      : "Narration on. Download the narration voice in Settings before lessons can speak."
  );
}

/** Everything the module-scope item builders need from the component. */
interface PaletteBuildContext {
  chats: readonly { readonly id: string; readonly title: string }[];
  courses: readonly {
    readonly completedLessonCount: number;
    readonly id: string;
    readonly lessonCount: number;
    readonly status: string;
    readonly title: string;
  }[];
  isSignedIn: boolean;
  /** Prefetches one conversation before the pointer lands on its row. */
  prefetchChat: (chatId: string) => void;
  /** Prefetches one course before the pointer lands on its row. */
  prefetchCourse: (courseId: string) => void;
  /** Prefetches the data a page needs before the pointer lands on it. */
  prefetchPage: (to: string) => void;
  pathname: string;
  /** Opens the delete confirm dialog for the chat being viewed. */
  requestDeleteChat: (chatId: string) => void;
  /** Signs the learner out everywhere this session knows about. */
  runSignOut: () => void;
  setTheme: (theme: "dark" | "light") => void;
  streamingChats: readonly { readonly chatId: string }[];
  navigate: (options: { to: string }) => void;
  navigateToChat: (chatId: string) => void;
  navigateToCourse: (courseId: string) => void;
  resolvedTheme: string | undefined;
}

function buildPageItems(context: PaletteBuildContext): PaletteItem[] {
  const items: PaletteItem[] = [];
  for (const page of PAGE_LINKS) {
    if (isCurrentPage(page.to, context.pathname)) {
      continue;
    }
    const PageIcon = page.icon;
    items.push({
      group: "Pages",
      icon: <PageIcon />,
      id: `page-${page.to}`,
      label: page.label,
      prefetch: () => {
        context.prefetchPage(page.to);
      },
      run: () => {
        context.navigate({ to: page.to });
      },
    });
  }
  return items;
}

function buildActionItems(context: PaletteBuildContext): PaletteItem[] {
  const nextTheme = context.resolvedTheme === "dark" ? "light" : "dark";
  const ThemeIcon = nextTheme === "dark" ? MoonStarIcon : SunIcon;

  const items: PaletteItem[] = [
    {
      group: "Actions",
      icon: <ThemeIcon />,
      id: "action-theme",
      keywords: "dark light appearance color scheme",
      label: `Switch to ${nextTheme} theme`,
      run: () => {
        context.setTheme(nextTheme);
      },
    },
    {
      group: "Actions",
      icon: <PlusIcon />,
      id: "action-new-chat",
      keywords: "new conversation start",
      label: "New chat",
      run: () => {
        if (context.pathname === "/chat") {
          requestNewChat();
          return;
        }
        context.navigate({ to: "/chat" });
      },
    },
  ];

  // Contextual: only meaningful while generation is actually running.
  if (context.streamingChats.length > 0) {
    const runningCount = context.streamingChats.length;
    items.push({
      group: "Actions",
      hint: runningCount === 1 ? "1 running" : `${runningCount} running`,
      icon: <SquareIcon />,
      id: "action-stop-generating",
      keywords: "stop abort cancel generating",
      label: "Stop generating",
      run: () => {
        for (const chat of context.streamingChats) {
          stopStreamingChat(chat.chatId);
        }
      },
    });
  }

  const narrationEnabled = readVoicePreferences().enabled;
  const NarrationIcon = narrationEnabled ? VolumeXIcon : Volume2Icon;
  items.push({
    group: "Actions",
    icon: <NarrationIcon />,
    id: "action-toggle-narration",
    keywords: "voice speech read aloud narration sound",
    label: narrationEnabled ? "Turn narration off" : "Turn narration on",
    run: () => {
      toggleNarration();
    },
  });

  // Contextual: deleting is offered only for the chat being viewed.
  const viewedChatId = currentChatId(context.pathname);
  if (context.isSignedIn && viewedChatId !== null) {
    items.push({
      group: "Actions",
      icon: <Trash2Icon />,
      id: "action-delete-chat",
      keywords: "remove conversation delete",
      label: "Delete this chat",
      run: () => {
        context.requestDeleteChat(viewedChatId);
      },
    });
  }

  if (context.isSignedIn) {
    items.push({
      group: "Actions",
      icon: <LogOutIcon />,
      id: "action-sign-out",
      keywords: "logout leave exit account",
      label: "Sign out",
      run: () => {
        context.runSignOut();
      },
    });
  }

  return items;
}

function buildChatItems(context: PaletteBuildContext): PaletteItem[] {
  return context.chats.slice(0, 24).map((chat) => ({
    group: "Chats" as const,
    icon: <MessageSquareIcon />,
    id: `chat-${chat.id}`,
    label: chat.title,
    prefetch: () => {
      context.prefetchChat(chat.id);
    },
    run: () => {
      context.navigateToChat(chat.id);
    },
  }));
}

/** Completion percent for a course row's hint, clamped to 0-100. */
function coursePercent(course: {
  completedLessonCount: number;
  lessonCount: number;
}): number {
  if (course.lessonCount === 0) {
    return 0;
  }
  return Math.min(
    Math.round((course.completedLessonCount / course.lessonCount) * 100),
    100
  );
}

function buildCourseItems(context: PaletteBuildContext): PaletteItem[] {
  return context.courses.slice(0, 16).map((course) => {
    const percent = coursePercent(course);
    return {
      group: "Courses" as const,
      hint: `${percent}%`,
      icon: <BookOpenIcon />,
      id: `course-${course.id}`,
      keywords: `${course.status} ${percent}%`,
      label: course.title,
      prefetch: () => {
        context.prefetchCourse(course.id);
      },
      run: () => {
        context.navigateToCourse(course.id);
      },
    };
  });
}

function buildPaletteItems(context: PaletteBuildContext): PaletteItem[] {
  return [
    ...buildPageItems(context),
    ...buildActionItems(context),
    ...buildChatItems(context),
    ...buildCourseItems(context),
  ];
}

/** Visible (filtered, capped) items with their flat list index attached. */
function visiblePaletteItems(
  items: readonly PaletteItem[],
  pathname: string,
  query: string
): (PaletteItem & { index: number })[] {
  const normalizedQuery = query.trim().toLowerCase();
  const visible: (PaletteItem & { index: number })[] = [];
  for (const group of paletteGroupOrder(pathname)) {
    const groupItems = filterPaletteEntries(
      items.filter((item) => item.group === group),
      query
    ).slice(0, normalizedQuery === "" ? 5 : 8);
    for (const item of groupItems) {
      visible.push({ ...item, index: visible.length });
    }
  }
  return visible;
}

/** Keyboard navigation for the combobox, kept module-scope so the component
 * body stays readable. */
function createKeyDownHandler(deps: {
  onRunActive: () => void;
  safeActiveIndex: number;
  setActiveIndex: (next: number) => void;
  visibleCount: number;
}): (event: KeyboardEvent<HTMLInputElement>) => void {
  return (event) => {
    const { onRunActive, safeActiveIndex, setActiveIndex, visibleCount } = deps;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex(
        visibleCount === 0 ? 0 : (safeActiveIndex + 1) % visibleCount
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(
        visibleCount === 0
          ? 0
          : (safeActiveIndex - 1 + visibleCount) % visibleCount
      );
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(Math.max(visibleCount - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      onRunActive();
    }
  };
}

/** One listbox row; extracted so the palette body stays scannable. */
function PaletteOption({
  isActive,
  item,
  onHover,
  onSelect,
}: {
  isActive: boolean;
  item: PaletteItem & { index: number };
  onHover: (index: number) => void;
  onSelect: () => void;
}): ReactElement {
  return (
    <button
      aria-selected={isActive}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors duration-75 ${
        isActive
          ? "bg-muted text-foreground"
          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
      }`}
      id={`command-item-${item.index}`}
      onClick={onSelect}
      onPointerEnter={() => {
        onHover(item.index);
      }}
      role="option"
      tabIndex={-1}
      type="button"
    >
      <span className="border-border/70 bg-card flex size-6 shrink-0 items-center justify-center rounded-md border [&_svg]:size-3.5">
        {item.icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {item.hint === undefined ? null : (
        <span className="text-muted-foreground/70 shrink-0 font-mono text-[10px] tabular-nums">
          {item.hint}
        </span>
      )}
    </button>
  );
}

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): ReactElement {
  const trpc = useTRPC();
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { resolvedTheme, setTheme } = useTheme();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const { data: session } = authClient.useSession();
  const isSignedIn = session !== null && session !== undefined;
  const streamingChats = useSyncExternalStore(
    subscribeToChatActivity,
    getStreamingChatsSnapshot,
    getStreamingChatsSnapshot
  );

  // Data is prefetched the moment the palette opens, so typing filters
  // against a cache that is already warm; nothing is fetched while closed.
  useEffect(() => {
    if (!open || !isSignedIn) {
      return;
    }
    void queryClient.ensureQueryData(trpc.chats.list.queryOptions());
    void queryClient.ensureQueryData(trpc.courses.list.queryOptions());
  }, [isSignedIn, open, queryClient, trpc]);

  const chatsQuery = useQuery({
    ...trpc.chats.list.queryOptions(),
    enabled: open && isSignedIn,
  });
  const coursesQuery = useQuery({
    ...trpc.courses.list.queryOptions(),
    enabled: open && isSignedIn,
  });

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [pendingDeleteChatId, setPendingDeleteChatId] = useState<string | null>(
    null
  );
  const [isDeletingChat, setIsDeletingChat] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  // Reset in the closing event, not in an effect: opening always starts from
  // an empty query and the first row, without a second render pass.
  function handleOpenChange(nextOpen: boolean): void {
    if (!nextOpen) {
      setQuery("");
      setActiveIndex(0);
    }
    onOpenChange(nextOpen);
  }

  function runItem(item: PaletteItem): void {
    playInteractionCue("navigate", { emphasis: "subtle" });
    handleOpenChange(false);
    item.run();
  }

  function prefetchPage(to: string): void {
    if (!isSignedIn) {
      return;
    }
    if (to === "/chat") {
      void queryClient.prefetchQuery(trpc.chats.list.queryOptions());
      return;
    }
    if (to === "/courses") {
      void queryClient.prefetchQuery(trpc.courses.list.queryOptions());
      void queryClient.prefetchQuery(trpc.courses.listBadges.queryOptions());
    }
  }

  async function signOut(): Promise<void> {
    try {
      const { error } = await authClient.signOut();
      if (error !== null) {
        toast.error(error.message || error.statusText || "Couldn't sign out.");
        return;
      }
      resetChatRuntime();
      queryClient.clear();
      await navigate({ to: "/" });
    } catch {
      toast.error("Couldn't sign out. Check your connection and try again.");
    }
  }

  async function deleteChat(chatId: string): Promise<void> {
    setIsDeletingChat(true);
    try {
      await trpcClient.chats.remove.mutate({ chatId });
    } catch (deleteError: unknown) {
      setIsDeletingChat(false);
      setPendingDeleteChatId(null);
      toast.error(
        deleteError instanceof Error
          ? deleteError.message
          : "The chat could not be deleted. Try again."
      );
      return;
    }
    setIsDeletingChat(false);
    setPendingDeleteChatId(null);
    void queryClient.invalidateQueries({
      queryKey: trpc.chats.list.queryKey(),
    });
    const wasViewing = isViewingChat(chatId);
    const onUnsavedChatRoute =
      typeof window !== "undefined" && window.location.pathname === "/chat";
    forgetDeletedChat(chatId);
    if (wasViewing) {
      if (onUnsavedChatRoute) {
        requestNewChat();
      } else {
        startEmptyChat();
        void navigate({ to: "/chat" });
      }
    }
    toast.success("Chat deleted");
  }

  const items = buildPaletteItems({
    chats: chatsQuery.data ?? [],
    courses: coursesQuery.data ?? [],
    isSignedIn,
    navigate: (options) => {
      void navigate(options);
    },
    navigateToChat: (chatId) => {
      void navigate({ params: { chatId }, to: "/chat/$chatId" });
    },
    navigateToCourse: (courseId) => {
      void navigate({ params: { courseId }, to: "/courses/$courseId" });
    },
    pathname,
    prefetchChat: (chatId) => {
      void queryClient.prefetchQuery(trpc.chats.get.queryOptions({ chatId }));
    },
    prefetchCourse: (courseId) => {
      void queryClient.prefetchQuery(
        trpc.courses.get.queryOptions({ courseId })
      );
    },
    prefetchPage,
    requestDeleteChat: (chatId) => {
      setPendingDeleteChatId(chatId);
    },
    resolvedTheme,
    runSignOut: signOut,
    setTheme: (theme) => {
      setTheme(theme);
    },
    streamingChats,
  });

  const visibleItems = visiblePaletteItems(items, pathname, query);

  const visibleGroups = paletteGroupOrder(pathname)
    .map((group) => ({
      group,
      items: visibleItems.filter((item) => item.group === group),
    }))
    .filter((entry) => entry.items.length > 0);

  const safeActiveIndex =
    visibleItems.length === 0
      ? 0
      : Math.min(activeIndex, visibleItems.length - 1);

  useEffect(() => {
    if (visibleItems.length === 0) {
      return;
    }
    const activeElement = document.querySelector(
      `#command-item-${safeActiveIndex}`
    );
    // Optional call: browsers all have scrollIntoView, but reduced DOM
    // implementations (jsdom) do not.
    activeElement?.scrollIntoView?.({ block: "nearest" });
  }, [safeActiveIndex, visibleItems.length]);

  const handleKeyDown = createKeyDownHandler({
    onRunActive: () => {
      const activeItem = visibleItems[safeActiveIndex];
      if (activeItem !== undefined) {
        runItem(activeItem);
      }
    },
    safeActiveIndex,
    setActiveIndex,
    visibleCount: visibleItems.length,
  });

  const deleteTargetTitle =
    (chatsQuery.data ?? []).find((chat) => chat.id === pendingDeleteChatId)
      ?.title ?? null;

  return (
    <>
      <Dialog.Root onOpenChange={handleOpenChange} open={open}>
        <Dialog.Portal>
          <Dialog.Backdrop className="bg-background/60 fixed inset-0 z-50 backdrop-blur-sm" />
          <Dialog.Popup className="bg-popover text-popover-foreground fixed top-[12vh] left-1/2 z-50 w-[min(94vw,38rem)] -translate-x-1/2 overflow-hidden rounded-xl border shadow-2xl shadow-black/10 outline-none">
            <Dialog.Title className="sr-only">Command menu</Dialog.Title>
            <div className="border-border/80 flex items-center gap-2.5 border-b px-3.5">
              <SearchIcon
                aria-hidden="true"
                className="text-muted-foreground size-4 shrink-0"
              />
              <input
                aria-activedescendant={
                  visibleItems.length === 0
                    ? undefined
                    : `command-item-${safeActiveIndex}`
                }
                aria-autocomplete="list"
                aria-controls="command-palette-list"
                aria-expanded={open}
                aria-label="Search commands"
                className="placeholder:text-muted-foreground h-11 w-full min-w-0 bg-transparent text-[14px] outline-none"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Search or jump to…"
                ref={inputRef}
                role="combobox"
                value={query}
              />
              <Kbd>esc</Kbd>
            </div>

            <div
              aria-label="Commands"
              className="max-h-[min(56vh,22rem)] overflow-y-auto overscroll-contain p-1.5"
              id="command-palette-list"
              role="listbox"
            >
              {visibleItems.length === 0 ? (
                <p className="text-muted-foreground px-2.5 py-8 text-center text-xs">
                  {`No matches for “${query.trim()}”`}
                </p>
              ) : (
                visibleGroups.map(({ group, items: groupItems }) => (
                  <div
                    aria-labelledby={`command-group-${group}`}
                    key={group}
                    role="group"
                  >
                    <p
                      className="section-label px-2.5 pt-2 pb-1.5"
                      id={`command-group-${group}`}
                    >
                      {group}
                    </p>
                    {groupItems.map((item) => (
                      <PaletteOption
                        isActive={item.index === safeActiveIndex}
                        item={item}
                        key={item.id}
                        onHover={(index) => {
                          setActiveIndex(index);
                          item.prefetch?.();
                        }}
                        onSelect={() => {
                          runItem(item);
                        }}
                      />
                    ))}
                  </div>
                ))
              )}
            </div>

            <div className="border-border/80 bg-card/40 text-muted-foreground flex items-center justify-between gap-3 border-t px-3 py-2 text-[11px]">
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-1">
                  <Kbd>↑</Kbd>
                  <Kbd>↓</Kbd>
                  Navigate
                </span>
                <span className="flex items-center gap-1">
                  <Kbd>↵</Kbd>
                  Open
                </span>
                <span className="flex items-center gap-1">
                  <Kbd>esc</Kbd>
                  Close
                </span>
              </div>
              <span className="font-mono text-[10px]">⌘K</span>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Destructive commands confirm here, after the palette has closed
        and unmounted its own portal. */}
      <AlertDialog
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setPendingDeleteChatId(null);
          }
        }}
        open={pendingDeleteChatId !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteTargetTitle === null
                ? "Delete this chat?"
                : `Delete “${deleteTargetTitle}”?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              The conversation and its messages are removed permanently.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setPendingDeleteChatId(null);
              }}
            >
              Keep the chat
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive/10 text-destructive hover:bg-destructive/20"
              disabled={isDeletingChat}
              onClick={() => {
                const chatId = pendingDeleteChatId;
                if (chatId !== null) {
                  void deleteChat(chatId);
                }
              }}
            >
              {isDeletingChat ? "Deleting…" : "Delete chat"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
