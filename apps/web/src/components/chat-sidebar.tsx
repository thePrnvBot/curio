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
import { Button } from "@curio/ui/components/button";
import { Skeleton } from "@curio/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { isTRPCClientError } from "@trpc/client";
import {
  BookOpenIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlusIcon,
  SettingsIcon,
  TrashIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { useChatSidebarLayout } from "@/components/chat-sidebar-layout";
import {
  forgetDeletedChat,
  getStreamingChatsSnapshot,
  isViewingChat,
  requestNewChat,
  startEmptyChat,
  subscribeToChatActivity,
} from "@/utils/chat-runtime";
import { playInteractionCue } from "@/utils/sound";
import { shouldShowToast } from "@/utils/toast-dedupe";
import { useTRPC } from "@/utils/trpc";
import { useMobileDrawerFocus } from "@/utils/use-mobile-drawer-focus";

import { restoreChatToList } from "./chat-list-cache";

function formatUsageTokens(tokens: number) {
  if (tokens < 1000) {
    return String(tokens);
  }

  const thousands = tokens / 1000;

  return `${thousands < 10 ? thousands.toFixed(1) : Math.round(thousands)}k`;
}

function formatUsageCost(micros: number) {
  const usd = micros / 1_000_000;

  if (usd > 0 && usd < 0.01) {
    return `~$${usd.toFixed(4)}`;
  }

  return `~$${usd.toFixed(2)}`;
}

function chatRowClass({
  isActive,
  isStreamingRow,
}: {
  isActive: boolean;
  isStreamingRow: boolean;
}) {
  const base =
    "hover:bg-muted focus-visible:ring-ring min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-sm transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none";

  if (isActive) {
    return `${base} bg-muted text-foreground font-medium`;
  }

  if (isStreamingRow) {
    return `${base} text-foreground`;
  }

  return `${base} text-muted-foreground`;
}

const deleteTriggerClass =
  "text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-6 shrink-0 items-center justify-center rounded-sm transition duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3 [&_svg]:shrink-0";

function ChatDeleteAction({
  chatId,
  chatTitle,
  isDeleting,
  isHidden,
  onDelete,
}: {
  chatId: string;
  chatTitle: string;
  isDeleting: boolean;
  isHidden: boolean;
  onDelete: (chatId: string) => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
      <button
        aria-label={`Delete chat ${chatTitle}`}
        className={`${deleteTriggerClass} ${
          isHidden ? "invisible" : ""
        } opacity-0 transition-opacity group-hover/link:opacity-100 max-md:opacity-100`}
        disabled={isDeleting}
        onClick={() => {
          setConfirmOpen(true);
        }}
        type="button"
      >
        <TrashIcon aria-hidden="true" />
        <span className="sr-only">Delete chat</span>
      </button>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{`Delete "${chatTitle}"?`}</AlertDialogTitle>
          <AlertDialogDescription>
            The conversation and its transcript are removed permanently. This
            cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            onClick={() => {
              setConfirmOpen(false);
            }}
          >
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={isDeleting}
            onClick={() => {
              onDelete(chatId);
            }}
          >
            {isDeleting ? "Deleting…" : "Delete chat"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function CollapsedChatsRail({
  collapseToggle,
  onStartNewChat,
  streamingCount,
}: {
  collapseToggle: ReactNode;
  onStartNewChat: () => void;
  streamingCount: number;
}) {
  return (
    <aside className="bg-sidebar border-border/70 hidden h-full w-11 shrink-0 flex-col items-center border-r py-2 md:flex">
      {collapseToggle}
      <Button
        className="mt-2"
        onClick={onStartNewChat}
        size="icon-xs"
        variant="outline"
      >
        <PlusIcon />
        <span className="sr-only">New chat</span>
      </Button>
      <nav aria-label="Workspace" className="mt-2 flex flex-col gap-1">
        <Link
          aria-label="Courses"
          className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex size-7 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none"
          to="/courses"
        >
          <BookOpenIcon aria-hidden="true" className="size-3.5" />
        </Link>
        <Link
          aria-label="Settings"
          className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex size-7 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none"
          to="/settings"
        >
          <SettingsIcon aria-hidden="true" className="size-3.5" />
        </Link>
      </nav>
      {streamingCount > 0 && (
        <div className="bg-muted relative mx-auto mt-auto h-1 w-6 overflow-hidden rounded-full">
          <span className="sr-only">{`${streamingCount} chat${streamingCount === 1 ? "" : "s"} working`}</span>
          <div className="animate-chat-activity-sweep via-brand absolute inset-y-0 left-0 h-full w-1/3 rounded-full bg-linear-to-r from-transparent to-transparent" />
        </div>
      )}
    </aside>
  );
}

function ChatSidebarList({
  activeChatDeletion,
  activeChatId,
  chats,
  isDeleting,
  isError,
  isLoading,
  onDelete,
  onRetry,
  onSelectChat,
  streamingChatIds,
}: {
  activeChatDeletion: boolean;
  activeChatId: string | null;
  chats: readonly { readonly id: string; readonly title: string }[] | undefined;
  isDeleting: boolean;
  isError: boolean;
  isLoading: boolean;
  onDelete: (chatId: string) => void;
  onRetry: () => void;
  onSelectChat: () => void;
  streamingChatIds: ReadonlySet<string>;
}) {
  return (
    <nav className="flex-1 space-y-0.5 overflow-y-auto overscroll-none px-2 pb-2">
      {isLoading && (
        <div aria-busy="true" className="space-y-0.5 p-2">
          {[0, 1, 2, 3].map((chatRow) => (
            <Skeleton
              className="h-6 w-full"
              key={`chats-loading-${chatRow}`}
              rounding="md"
            />
          ))}
        </div>
      )}
      {isError && (
        <div className="text-muted-foreground space-y-2 p-2 text-xs">
          <p>Could not load chats.</p>
          <button
            className="border-border hover:bg-muted focus-visible:ring-ring rounded-md border px-2 py-1 font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
            onClick={onRetry}
            type="button"
          >
            Retry
          </button>
        </div>
      )}
      {chats?.length === 0 && (
        <div className="text-muted-foreground p-2 text-xs">
          No chats yet. Start a conversation!
        </div>
      )}
      {chats?.map((chat) => {
        const isStreamingRow = streamingChatIds.has(chat.id);

        return (
          <div
            className={
              isStreamingRow
                ? "border-brand/20 bg-brand/5 group/link relative flex items-center overflow-hidden rounded-md border-b"
                : "group/link flex items-center"
            }
            key={chat.id}
          >
            {isStreamingRow && (
              <div className="bg-muted/50 absolute inset-x-0 bottom-0 h-0.5 overflow-hidden rounded-full">
                <div className="animate-chat-activity-sweep via-brand absolute inset-y-0 left-0 h-full w-1/3 bg-linear-to-r from-transparent to-transparent" />
              </div>
            )}
            <Link
              aria-current={activeChatId === chat.id ? "page" : undefined}
              className={chatRowClass({
                isActive: activeChatId === chat.id,
                isStreamingRow,
              })}
              data-cue="navigate"
              onClick={onSelectChat}
              params={{ chatId: chat.id }}
              to="/chat/$chatId"
            >
              {chat.title}
            </Link>
            {isStreamingRow ? (
              <span
                aria-hidden="true"
                className="text-muted-foreground mr-1 text-xs"
              >
                ···
              </span>
            ) : (
              <ChatDeleteAction
                chatId={chat.id}
                chatTitle={chat.title}
                isDeleting={isDeleting}
                isHidden={activeChatDeletion}
                onDelete={onDelete}
              />
            )}
          </div>
        );
      })}
    </nav>
  );
}

export default function ChatSidebar() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const params = useParams({ strict: false });
  const activeChatId = params.chatId ?? null;
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const { isLeftCollapsed: isCollapsed, toggleLeft } = useChatSidebarLayout();

  const drawerRef = useRef<HTMLElement>(null);
  useMobileDrawerFocus({
    drawerRef,
    isOpen: isMobileOpen,
    onClose: () => {
      setIsMobileOpen(false);
    },
  });

  function startNewChat() {
    setIsMobileOpen(false);

    if (window.location.pathname === "/chat") {
      requestNewChat();

      return;
    }

    void navigate({ to: "/chat" });
  }

  const streamingChats = useSyncExternalStore(
    subscribeToChatActivity,
    getStreamingChatsSnapshot,
    getStreamingChatsSnapshot
  );

  const streamingChatIds = new Set(
    streamingChats.map((streamingChat) => streamingChat.chatId)
  );

  const chatsQuery = useQuery(trpc.chats.list.queryOptions());
  const chatsListQueryKey = trpc.chats.list.queryOptions().queryKey;

  const activeChatUsageQuery = useQuery({
    ...trpc.chats.usage.queryOptions({ chatId: activeChatId ?? "" }),
    enabled: activeChatId !== null,
  });

  const activeChatUsage = activeChatUsageQuery.data ?? null;

  const deleteChatMutation = useMutation(
    trpc.chats.remove.mutationOptions({
      onMutate: async ({ chatId }) => {
        await queryClient.cancelQueries({ queryKey: chatsListQueryKey });
        const previousChats = queryClient.getQueryData(chatsListQueryKey);

        const previousChatIndex =
          previousChats?.findIndex((chat) => chat.id === chatId) ?? -1;

        const previousChat =
          previousChatIndex < 0
            ? undefined
            : previousChats?.[previousChatIndex];

        queryClient.setQueryData(chatsListQueryKey, (chats) =>
          chats?.filter((chat) => chat.id !== chatId)
        );

        return { previousChat, previousChatIndex };
      },
      onError: (deleteError, _variables, context) => {
        const errorPayload = isTRPCClientError(deleteError)
          ? z
              .object({ data: z.object({ code: z.string() }) })
              .safeParse(deleteError)
          : null;

        const alreadyDeleted =
          errorPayload?.success === true &&
          errorPayload.data.data.code === "NOT_FOUND";

        const previousChat = context?.previousChat;

        if (!alreadyDeleted && previousChat !== undefined) {
          queryClient.setQueryData(chatsListQueryKey, (chats) =>
            restoreChatToList(
              chats,
              previousChat,
              context?.previousChatIndex ?? -1
            )
          );
        }

        playInteractionCue("error", { emphasis: "subtle" });

        if (shouldShowToast(deleteError.message)) {
          toast.error(deleteError.message);
        }
      },
      onSuccess: async (_data, variables) => {
        playInteractionCue("close", { emphasis: "strong" });
        toast.success("Chat deleted");
        const { pathname } = window.location;
        const wasViewing = isViewingChat(variables.chatId);
        forgetDeletedChat(variables.chatId);

        if (wasViewing) {
          if (pathname === "/chat") {
            requestNewChat();
          } else {
            startEmptyChat();
            await navigate({ to: "/chat" });
          }
        }
      },
      onSettled: async () => {
        await queryClient.invalidateQueries({
          queryKey: chatsListQueryKey,
        });
      },
    })
  );

  const activeChatDeletion =
    activeChatId !== null &&
    deleteChatMutation.variables?.chatId === activeChatId;

  const collapseToggle = (
    <Button
      aria-label={
        isCollapsed ? "Expand chats sidebar" : "Collapse chats sidebar"
      }
      className="max-md:hidden"
      onClick={() => {
        playInteractionCue("toggle", { emphasis: "subtle" });
        toggleLeft();
      }}
      size="icon-xs"
      variant="ghost"
    >
      {isCollapsed ? <PanelLeftOpenIcon /> : <PanelLeftCloseIcon />}
      <span className="sr-only">Toggle chats sidebar</span>
    </Button>
  );

  if (isCollapsed) {
    return (
      <>
        <CollapsedChatsRail
          collapseToggle={collapseToggle}
          onStartNewChat={startNewChat}
          streamingCount={streamingChats.length}
        />
        <Button
          aria-label="Open chats"
          className="fixed top-16 left-3 z-40 md:hidden"
          onClick={() => {
            toggleLeft();
            setIsMobileOpen(true);
          }}
          size="icon-sm"
          variant="outline"
        >
          <PanelLeftOpenIcon />
        </Button>
      </>
    );
  }

  return (
    <>
      <Button
        aria-label="Open chats"
        className="fixed top-16 left-3 z-40 md:hidden"
        onClick={() => {
          setIsMobileOpen(true);
        }}
        size="icon-sm"
        variant="outline"
      >
        <PanelLeftOpenIcon />
      </Button>
      <button
        aria-hidden={!isMobileOpen}
        aria-label="Close chats"
        className={`fixed inset-0 z-40 bg-black/40 transition-opacity duration-200 md:hidden ${
          isMobileOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={() => {
          setIsMobileOpen(false);
        }}
        tabIndex={isMobileOpen ? 0 : -1}
        type="button"
      />
      <aside
        aria-label={isMobileOpen ? "Chats" : undefined}
        aria-modal={isMobileOpen ? true : undefined}
        className={`bg-sidebar border-border/70 h-full w-64 shrink-0 flex-col border-r max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:flex max-md:w-72 max-md:shadow-xl max-md:transition max-md:duration-300 max-md:ease-out md:flex ${
          isMobileOpen
            ? "max-md:visible max-md:translate-x-0"
            : "max-md:pointer-events-none max-md:invisible max-md:-translate-x-full"
        }`}
        ref={drawerRef}
        role={isMobileOpen ? "dialog" : undefined}
        tabIndex={isMobileOpen ? -1 : undefined}
      >
        <div className="flex items-center justify-between px-3 py-2.5">
          <Button
            aria-label="Close chats"
            className="md:hidden"
            onClick={() => {
              setIsMobileOpen(false);
            }}
            size="icon-xs"
            variant="ghost"
          >
            <XIcon />
          </Button>
          <span className="section-label">Chats</span>
          <div className="flex items-center gap-1">
            <Button
              onClick={() => {
                playInteractionCue("navigate", { emphasis: "subtle" });
                startNewChat();
              }}
              size="icon-xs"
              variant="outline"
            >
              <PlusIcon />
              <span className="sr-only">New chat</span>
            </Button>
            {collapseToggle}
          </div>
        </div>
        <ChatSidebarList
          activeChatDeletion={activeChatDeletion}
          activeChatId={activeChatId}
          chats={chatsQuery.data}
          isDeleting={deleteChatMutation.isPending}
          isError={chatsQuery.isError}
          isLoading={chatsQuery.isLoading}
          onDelete={(chatId) => {
            if (!deleteChatMutation.isPending) {
              deleteChatMutation.mutate({ chatId });
            }
          }}
          onRetry={() => {
            void chatsQuery.refetch();
          }}
          onSelectChat={() => {
            setIsMobileOpen(false);
          }}
          streamingChatIds={streamingChatIds}
        />
        {activeChatUsage === null ? null : (
          <p className="text-muted-foreground border-border/70 mx-2 mt-2 border-t px-2 pt-2 text-xs leading-4 tabular-nums">
            {formatUsageTokens(activeChatUsage.totalTokens)} tokens
            {activeChatUsage.estimatedCostMicros === null
              ? ""
              : ` · ${formatUsageCost(activeChatUsage.estimatedCostMicros)}`}
          </p>
        )}
        <nav
          aria-label="Workspace"
          className="border-border/70 mt-auto grid gap-0.5 border-t px-2 py-2"
        >
          <Link
            className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring flex min-h-9 items-center gap-2 rounded-md px-2 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
            onClick={() => {
              setIsMobileOpen(false);
            }}
            to="/courses"
          >
            <BookOpenIcon aria-hidden="true" className="size-4 shrink-0" />
            Courses
          </Link>
          <Link
            className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring flex min-h-9 items-center gap-2 rounded-md px-2 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
            onClick={() => {
              setIsMobileOpen(false);
            }}
            to="/settings"
          >
            <SettingsIcon aria-hidden="true" className="size-4 shrink-0" />
            Settings
          </Link>
        </nav>
      </aside>
    </>
  );
}
