import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import {
  getStreamingChatsSnapshot,
  subscribeToChatActivity,
} from "@/utils/chat-runtime";
import { playInteractionCue } from "@/utils/sound";
import { useTRPC } from "@/utils/trpc";

import { DeleteChatDialog } from "./command-palette/delete-chat-dialog";
import { PaletteDialog } from "./command-palette/palette-dialog";
import {
  visiblePaletteGroups,
  visiblePaletteItems,
} from "./command-palette/palette-filter";
import { buildPaletteItems } from "./command-palette/palette-items";
import { usePlatformShortcutLabel } from "./command-palette/palette-kbd";
import { createKeyDownHandler } from "./command-palette/palette-keyboard";
import type {
  IndexedPaletteItem,
  PaletteItem,
} from "./command-palette/palette-types";
import { useChatDeletion } from "./command-palette/use-chat-deletion";

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  const streamingChats = useSyncExternalStore(
    subscribeToChatActivity,
    getStreamingChatsSnapshot,
    getStreamingChatsSnapshot
  );

  const shortcutLabel = usePlatformShortcutLabel();

  useEffect(() => {
    if (!open) {
      return;
    }

    void queryClient.query({
      ...trpc.chats.list.queryOptions(),
      staleTime: "static",
    });
    void queryClient.query({
      ...trpc.courses.list.queryOptions(),
      staleTime: "static",
    });
  }, [open, queryClient, trpc]);

  const chatsQuery = useQuery({
    ...trpc.chats.list.queryOptions(),
    enabled: open,
  });

  const coursesQuery = useQuery({
    ...trpc.courses.list.queryOptions(),
    enabled: open,
  });

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setQuery("");
      setActiveIndex(0);
    }

    onOpenChange(nextOpen);
  }

  const {
    cancelDelete,
    confirmDelete,
    deleteTargetTitle,
    isDeletingChat,
    pendingDeleteChatId,
    requestDeleteChat,
  } = useChatDeletion(chatsQuery.data ?? [], () => {
    handleOpenChange(false);
  });

  useEffect(() => {
    let frame: number | undefined;

    if (open) {
      frame = requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }

    return () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  }, [open]);

  function runItem(item: PaletteItem) {
    playInteractionCue("navigate", { emphasis: "subtle" });

    if (item.keepOpen !== true) {
      handleOpenChange(false);
    }

    item.run();
  }

  function prefetchPage(to: string) {
    if (to === "/chat") {
      void queryClient.query(trpc.chats.list.queryOptions());

      return;
    }

    if (to === "/courses") {
      void queryClient.query(trpc.courses.list.queryOptions());
      void queryClient.query(trpc.courses.listBadges.queryOptions());
    }
  }

  function handleQueryChange(nextQuery: string) {
    setQuery(nextQuery);
    setActiveIndex(0);
  }

  const items = buildPaletteItems({
    chats: chatsQuery.data ?? [],
    courses: coursesQuery.data ?? [],
    navigate: (options) => {
      void navigate(options);
    },
    navigateToChat: (chatId) => {
      void navigate({ params: { chatId }, to: "/chat/$chatId" });
    },
    navigateToCourse: (courseId) => {
      void navigate({ params: { courseId }, to: "/courses/$courseId" });
    },
    onChatStopSettled: (chatId) => {
      void queryClient.invalidateQueries({
        queryKey: trpc.chats.list.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.chats.get.queryKey({ chatId }),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.chats.usage.queryKey({ chatId }),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.courses.pathKey(),
      });
    },
    pathname,
    prefetchChat: (chatId) => {
      void queryClient.query(trpc.chats.get.queryOptions({ chatId }));
    },
    prefetchCourse: (courseId) => {
      void queryClient.query(trpc.courses.get.queryOptions({ courseId }));
    },
    prefetchPage,
    requestDeleteChat,
    streamingChats,
  });

  const visibleItems = visiblePaletteItems(items, pathname, query);
  const visibleGroups = visiblePaletteGroups(visibleItems, pathname);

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

  function handleHoverItem(item: IndexedPaletteItem) {
    setActiveIndex(item.index);
    item.prefetch?.();
  }

  return (
    <>
      <PaletteDialog
        groups={visibleGroups}
        inputRef={inputRef}
        isLoading={
          chatsQuery.isPending ||
          coursesQuery.isPending ||
          chatsQuery.isFetching ||
          coursesQuery.isFetching
        }
        loadError={
          chatsQuery.isError || coursesQuery.isError
            ? "Some chats or courses couldn’t be loaded."
            : null
        }
        onHoverItem={handleHoverItem}
        onInputKeyDown={handleKeyDown}
        onOpenChange={handleOpenChange}
        onQueryChange={handleQueryChange}
        onRetryLoad={() => {
          void chatsQuery.refetch();
          void coursesQuery.refetch();
        }}
        onSelectItem={runItem}
        open={open}
        query={query}
        safeActiveIndex={safeActiveIndex}
        shortcutLabel={shortcutLabel}
        visibleItemCount={visibleItems.length}
      />

      <DeleteChatDialog
        deleteTargetTitle={deleteTargetTitle}
        isDeletingChat={isDeletingChat}
        onCancel={cancelDelete}
        onConfirm={confirmDelete}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !isDeletingChat) {
            cancelDelete();
          }
        }}
        open={pendingDeleteChatId !== null}
      />
    </>
  );
}
