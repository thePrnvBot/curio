// oxlint-disable jsx-a11y/prefer-tag-over-role -- a command palette is a custom listbox/option surface by definition
import { Dialog } from "@base-ui/react/dialog";
import { SearchIcon } from "lucide-react";
import type { KeyboardEvent, RefObject } from "react";

import type { VisiblePaletteGroup } from "./palette-filter";
import { PaletteGroupList } from "./palette-group-list";
import { Kbd } from "./palette-kbd";
import type { IndexedPaletteItem, PaletteItem } from "./palette-types";

export function PaletteDialog({
  groups,
  inputRef,
  onHoverItem,
  onInputKeyDown,
  onOpenChange,
  onQueryChange,
  onSelectItem,
  open,
  query,
  safeActiveIndex,
  shortcutLabel,
  visibleItemCount,
}: {
  groups: readonly VisiblePaletteGroup[];
  inputRef: RefObject<HTMLInputElement | null>;
  onHoverItem: (item: IndexedPaletteItem) => void;
  onInputKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onOpenChange: (open: boolean) => void;
  onQueryChange: (nextQuery: string) => void;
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

          <div
            aria-label="Commands"
            className="max-h-[min(56vh,22rem)] overflow-y-auto overscroll-contain p-1.5"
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

          <div className="border-border/80 bg-card/40 text-muted-foreground flex items-center justify-between gap-3 border-t px-3 py-2 text-xs">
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
            <span className="font-mono text-xs">{shortcutLabel}</span>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
