// oxlint-disable jsx-a11y/prefer-tag-over-role -- a command palette is a custom listbox/option surface by definition
import { Dialog } from "@base-ui/react/dialog";
import { Button } from "@curio/ui/components/button";
import { SearchIcon } from "lucide-react";
import type { KeyboardEvent, RefObject } from "react";

import type { VisiblePaletteGroup } from "./palette-filter";
import { PaletteGroupList } from "./palette-group-list";
import { Kbd } from "./palette-kbd";
import type { IndexedPaletteItem, PaletteItem } from "./palette-types";

export function PaletteDialog({
  groups,
  inputRef,
  isLoading,
  loadError,
  onHoverItem,
  onInputKeyDown,
  onOpenChange,
  onQueryChange,
  onRetryLoad,
  onSelectItem,
  open,
  query,
  safeActiveIndex,
  shortcutLabel,
  visibleItemCount,
}: {
  groups: readonly VisiblePaletteGroup[];
  inputRef: RefObject<HTMLInputElement | null>;
  isLoading: boolean;
  loadError: string | null;
  onHoverItem: (item: IndexedPaletteItem) => void;
  onInputKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onOpenChange: (open: boolean) => void;
  onQueryChange: (nextQuery: string) => void;
  onRetryLoad: () => void;
  onSelectItem: (item: PaletteItem) => void;
  open: boolean;
  query: string;
  safeActiveIndex: number;
  shortcutLabel: string;
  visibleItemCount: number;
}) {
  return (
    <Dialog.Root onOpenChange={onOpenChange} open={open}>
      <Dialog.Portal>
        <Dialog.Backdrop className="bg-background/75 fixed inset-0 z-50" />
        <Dialog.Popup className="bg-popover text-popover-foreground fixed top-[12vh] left-1/2 z-50 flex max-h-[calc(88svh-1.5rem)] w-[min(94vw,38rem)] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border shadow-2xl shadow-black/40 outline-none">
          <Dialog.Title className="sr-only">Command menu</Dialog.Title>
          <Dialog.Description className="sr-only">
            Search chats, courses, and actions.
          </Dialog.Description>
          <div className="border-border/80 flex shrink-0 items-center gap-2.5 border-b px-3.5">
            <SearchIcon
              aria-hidden="true"
              className="text-muted-foreground size-4 shrink-0"
            />
            <input
              aria-activedescendant={
                visibleItemCount === 0
                  ? undefined
                  : `command-item-${safeActiveIndex}`
              }
              aria-autocomplete="list"
              aria-controls="command-palette-list"
              aria-expanded={open}
              aria-label="Search commands"
              className="placeholder:text-muted-foreground h-11 w-full min-w-0 bg-transparent text-sm outline-none"
              onChange={(event) => {
                onQueryChange(event.target.value);
              }}
              onKeyDown={onInputKeyDown}
              placeholder="Search or jump to…"
              ref={inputRef}
              role="combobox"
              value={query}
            />
            <Kbd>esc</Kbd>
          </div>

          {loadError === null ? null : (
            <div
              className="border-destructive/25 bg-destructive/10 text-destructive flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 text-sm"
              role="alert"
            >
              <span className="min-w-0 break-words">{loadError}</span>
              <Button onClick={onRetryLoad} variant="outline">
                Retry
              </Button>
            </div>
          )}

          <div
            aria-busy={isLoading}
            aria-label="Commands"
            className="max-h-[min(56vh,22rem)] min-h-0 shrink overflow-y-auto overscroll-contain p-1.5"
            id="command-palette-list"
            role="listbox"
          >
            <PaletteGroupList
              groups={groups}
              onHoverItem={onHoverItem}
              onSelectItem={onSelectItem}
              query={query}
              safeActiveIndex={safeActiveIndex}
            />
          </div>

          <div className="border-border/80 bg-card/40 text-muted-foreground flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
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
            <span
              aria-live="polite"
              className="min-w-0 truncate font-mono text-xs"
            >
              {isLoading ? "Loading chats and courses…" : shortcutLabel}
            </span>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
