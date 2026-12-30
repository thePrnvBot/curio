"use client";

import { Button } from "@curio/ui/components/button";
import { cn } from "cn";
import { Maximize2Icon, TableIcon, XIcon } from "lucide-react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ComponentProps, CSSProperties } from "react";
import {
  StreamdownContext,
  TableCopyDropdown,
  TableDownloadButton,
} from "streamdown";



const DEFAULT_TABLE_MAX_HEIGHT = 300;

type MarkdownTableProps = Omit<ComponentProps<"table">, "ref"> & {
  readonly node?: unknown;
};

interface TableSize {
  readonly columns: number;
  readonly rows: number;
}

interface TableContentStyle extends CSSProperties {
  readonly "--table-max-height"?: string;
}

function measureMarkdownTable(table: HTMLTableElement | null) {
  if (table === null) {
    return null;
  }

  const headRowCount = table.tHead?.rows.length ?? 0;

  return {
    columns: table.rows[0]?.cells.length ?? 0,
    rows: Math.max(table.rows.length - headRowCount, 0),
  };
}

function toCssMaxHeight(value: number | string) {
  if (value === Number(value)) {
    return Number.isFinite(value) && value > 0 ? `${value}px` : undefined;
  }

  return value === "" || value === "0" ? undefined : String(value);
}

export function MarkdownTable({
  children,
  className,
  node: _node,
  ...props
}: MarkdownTableProps) {
  const streamdownContext = useContext(StreamdownContext);

  const [openWindow, setOpenWindow] = useState(false);
  const [size, setSize] = useState<TableSize | null>(null);
  const windowDialogRef = useRef<HTMLDialogElement>(null);
  const windowTableRef = useRef<HTMLTableElement | null>(null);

  const maxHeight = toCssMaxHeight(
    streamdownContext?.tableMaxHeight ?? DEFAULT_TABLE_MAX_HEIGHT
  );

  const contentStyle: TableContentStyle | undefined =
    maxHeight === undefined ? undefined : { "--table-max-height": maxHeight };

  const closeWindow = useCallback(() => {
    setOpenWindow(false);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (openWindow && event.key === "Escape") {
        closeWindow();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [closeWindow, openWindow]);

  useEffect(() => {
    const dialog = windowDialogRef.current;
    let cleanup: (() => void) | undefined;

    if (openWindow && dialog !== null) {
      if (dialog.showModal === undefined) {
        dialog.setAttribute("open", "");
        cleanup = () => {
          dialog.removeAttribute("open");
        };
      } else {
        dialog.showModal();
        cleanup = () => {
          if (dialog.open) {
            dialog.close();
          }
        };
      }
    }

    return () => {
      if (cleanup !== undefined) {
        cleanup();
      }
    };
  }, [openWindow]);

  const setWindowTable = useCallback((table: HTMLTableElement | null) => {
    windowTableRef.current = table;

    if (table !== null) {
      setSize(measureMarkdownTable(table));
    }
  }, []);

  const tableClassName = cn("divide-border w-full divide-y", className);

  return (
    <div
      className="border-border bg-sidebar/60 my-4 flex flex-col gap-2 rounded-lg border p-2"
      data-slot="table"
      data-streamdown="table-wrapper"
    >
      <div
        className="flex items-center justify-end gap-1"
        data-slot="table-toolbar"
      >
        <TableCopyDropdown />
        <TableDownloadButton />
        <Button
          aria-label="Expand table"
          onClick={() => {
            setOpenWindow(true);
          }}
          size="icon-sm"
          title="Expand table"
          variant="ghost"
        >
          <Maximize2Icon />
        </Button>
      </div>
      <div
        className="table-max-height border-border bg-background overflow-x-auto overflow-y-auto rounded-md border"
        data-slot="table-content"
        style={contentStyle}
      >
        <table className={tableClassName} data-streamdown="table" {...props}>
          {children}
        </table>
      </div>

      {openWindow ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-2 backdrop-blur-sm sm:p-4"
          data-slot="table-window-overlay"
        >
          <dialog
            aria-label="Expanded table"
            aria-modal="true"
            className="bg-background text-foreground border-border/80 fixed top-1/2 left-1/2 z-[90] m-0 flex max-h-[88vh] w-fit max-w-full -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border p-0 shadow-2xl shadow-black/20"
            data-slot="table-window"
            data-streamdown="table-wrapper"
            onCancel={(event) => {
              event.preventDefault();
              closeWindow();
            }}
            ref={windowDialogRef}
          >
            <header className="border-border/70 flex shrink-0 items-center gap-2 border-b px-4 py-1.5">
              <TableIcon className="text-muted-foreground size-3.5 shrink-0" />
              {size !== null && (
                <p className="text-muted-foreground truncate text-xs leading-none">
                  {size.columns} columns · {size.rows} rows
                </p>
              )}
              <div className="ml-auto flex shrink-0 items-center gap-0.5">
                <TableCopyDropdown />
                <TableDownloadButton />
                <Button
                  aria-label="Close table"
                  onClick={closeWindow}
                  size="icon-xs"
                  variant="ghost"
                >
                  <XIcon />
                </Button>
              </div>
            </header>
            <div className="min-h-0 overflow-auto overscroll-contain p-3">
              <table
                className="w-full border-collapse text-sm"
                ref={setWindowTable}
              >
                {children}
              </table>
            </div>
          </dialog>
        </div>
      ) : null}
    </div>
  );
}
