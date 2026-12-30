import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@curio/ui/components/alert-dialog";
import { Button } from "@curio/ui/components/button";
import { Skeleton } from "@curio/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { isTRPCClientError } from "@trpc/client";
import {
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlusIcon,
  TrashIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import type { ReactElement } from "react";
import { toast } from "sonner";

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

function chatRowClass({
  isActive,
  isStreamingRow,
}: {
  isActive: boolean;
  isStreamingRow: boolean;
}): string {
  const base =
    "hover:bg-muted focus-visible:ring-ring min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-[13px] transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none";
  if (isActive) {
    return `${base} bg-muted text-foreground font-medium`;
  }
  if (isStreamingRow) {
    return `${base} text-foreground`;
  }
  return `${base} text-muted-foreground`;
}

/** Compact row action: same 24px hit area as `Button size="icon-xs"` but with
 * a 12px glyph, so the trash reads as part of the row instead of a toolbar
 * control sitting on top of it. */
const deleteTriggerClass =
  "text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-6 shrink-0 items-center justify-center rounded-sm transition-[background-color,color,opacity] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3 [&_svg]:shrink-0";

/**
 * Delete action with the same confirmation pattern as courses: the trash
 * opens a dialog with clear copy, and only a confirmed action removes
 * anything.
 */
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
      <AlertDialogTrigger
        aria-label={`Delete chat ${chatTitle}`}
        className={`${deleteTriggerClass} ${
          isHidden ? "invisible" : ""
        } opacity-0 transition-opacity group-hover/link:opacity-100 max-md:opacity-100`}
        disabled={isDeleting}
        title="Delete chat"
      >
        <TrashIcon aria-hidden="true" />
        <span className="sr-only">Delete chat</span>
      </AlertDialogTrigger>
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
  collapseToggle: ReactElement;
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
      {streamingCount > 0 && (
        <div
          className="bg-muted relative mx-auto mt-auto h-1 w-6 overflow-hidden rounded-full"
          title={`${streamingCount} chat${streamingCount === 1 ? "" : "s"} working`}
        >
          <div className="animate-chat-activity-sweep via-brand absolute inset-y-0 left-0 h-full w-1/3 rounded-full bg-gradient-to-r from-transparent to-transparent" />
        </div>
      )}
    </aside>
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

  // Mobile drawer focus management: remembers the opener, traps Tab inside
  // the drawer, closes on Escape and returns focus to the opener.
  const drawerRef = useRef<HTMLElement>(null);
  useMobileDrawerFocus({
    drawerRef,
    isOpen: isMobileOpen,
    onClose: () => {
      setIsMobileOpen(false);
    },
  });

  function startNewChat(): void {
    setIsMobileOpen(false);
    if (window.location.pathname === "/chat") {
      requestNewChat();
      return;
    }
    void navigate({ to: "/chat" });
  }

  // Live activity store: which conversations have a Director stream running
  // right now, even the ones nobody is watching.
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

  // Confirmed deletes remove only their own row optimistically. Rollback must
  // not restore a whole stale list: another delete may have settled meanwhile.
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
        const alreadyDeleted =
          isTRPCClientError(deleteError) &&
          deleteError.data?.code === "NOT_FOUND";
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
            // The unsaved route is already mounted; rotate its state too.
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
        {/* Collapse is desktop-only. If a narrow viewport inherits the stored
          desktop state, keep a direct path back to the mobile drawer. */}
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
        className={`bg-sidebar border-border/70 h-full w-64 shrink-0 flex-col border-r max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:flex max-md:w-72 max-md:shadow-xl max-md:transition-[transform,visibility] max-md:duration-300 max-md:ease-[cubic-bezier(0.32,0.72,0,1)] md:flex ${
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
        <nav className="flex-1 space-y-0.5 overflow-y-auto overscroll-none px-2 pb-2">
          {chatsQuery.isLoading && (
            <div aria-busy="true" className="space-y-0.5 p-2">
              {[0, 1, 2, 3].map((chatRow) => (
                <Skeleton
                  className="h-6 w-full rounded-md"
                  key={`chats-loading-${chatRow}`}
                />
              ))}
            </div>
          )}
          {chatsQuery.isError && (
            <div className="text-muted-foreground space-y-2 p-2 text-xs">
              <p>Could not load chats.</p>
              <button
                className="border-border hover:bg-muted focus-visible:ring-ring rounded-md border px-2 py-1 font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
                onClick={() => {
                  void chatsQuery.refetch();
                }}
                type="button"
              >
                Retry
              </button>
            </div>
          )}
          {chatsQuery.data?.length === 0 && (
            <div className="text-muted-foreground p-2 text-xs">
              No chats yet. Start a conversation!
            </div>
          )}
          {chatsQuery.data?.map((chat) => {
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
                    <div className="animate-chat-activity-sweep via-brand absolute inset-y-0 left-0 h-full w-1/3 bg-gradient-to-r from-transparent to-transparent" />
                  </div>
                )}
                <Link
                  aria-current={activeChatId === chat.id ? "page" : undefined}
                  className={chatRowClass({
                    isActive: activeChatId === chat.id,
                    isStreamingRow,
                  })}
                  data-cue="navigate"
                  onClick={() => {
                    setIsMobileOpen(false);
                  }}
                  params={{ chatId: chat.id }}
                  to="/chat/$chatId"
                >
                  {chat.title}
                </Link>
                {isStreamingRow ? (
                  <span
                    aria-hidden="true"
                    className="text-muted-foreground mr-1 text-[10px]"
                    title="Director is working…"
                  >
                    ···
                  </span>
                ) : (
                  <ChatDeleteAction
                    chatId={chat.id}
                    chatTitle={chat.title}
                    isDeleting={deleteChatMutation.isPending}
                    isHidden={activeChatDeletion}
                    onDelete={(chatId) => {
                      if (!deleteChatMutation.isPending) {
                        deleteChatMutation.mutate({ chatId });
                      }
                    }}
                  />
                )}
              </div>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
