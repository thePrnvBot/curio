import { Button } from "@curio/ui/components/button";
import type { UIMessage } from "ai";
import { isToolUIPart } from "ai";
import { Option } from "effect";
import {
  ExternalLinkIcon,
  FileIcon,
  FilmIcon,
  FolderOpenIcon,
  ImageIcon,
  LinkIcon,
  MusicIcon,
  PackageIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import { useChatSidebarLayout } from "@/components/chat-sidebar-layout";
import {
  toArtifactToolEntry,
  toInlineDataArtifact,
  toWebReadToolOutput,
  toWebReadToolUrl,
  toWebSearchToolOutput,
} from "@/utils/chat-schemas";
import { scrollToSessionMessage } from "@/utils/chat-scroll";
import { trimUrlPunctuation } from "@/utils/links";
import { playInteractionCue } from "@/utils/sound";
import { useMobileDrawerFocus } from "@/utils/use-mobile-drawer-focus";

type SessionEntryKind =
  | "artifact"
  | "image"
  | "video"
  | "audio"
  | "file"
  | "link";

type MessagePart = UIMessage["parts"][number];

export interface ChatSessionEntry {
  readonly kind: SessionEntryKind;
  /** Stable id for row keys. */
  readonly key: string;
  /** Message id — used to scroll the conversation to the source. */
  readonly messageId: string;
  readonly title: string;
  /** External destination for link entries. */
  readonly url?: string;
}

const ENTRY_KIND_ORDER: readonly SessionEntryKind[] = [
  "artifact",
  "image",
  "video",
  "audio",
  "file",
  "link",
];

const ENTRY_KIND_LABELS: Record<SessionEntryKind, string> = {
  artifact: "Artifacts",
  image: "Images",
  video: "Video",
  audio: "Audio",
  file: "Files",
  link: "Links",
};

function classifyMediaEntry(mediaType: string) {
  if (mediaType.startsWith("image/")) {
    return "image";
  }

  if (mediaType.startsWith("video/")) {
    return "video";
  }

  if (mediaType.startsWith("audio/")) {
    return "audio";
  }

  return "file";
}

function pushCreateArtifactEntry(
  entries: ChatSessionEntry[],
  partInput: Parameters<typeof toArtifactToolEntry>[0],
  messageId: string,
  toolCallId: string
) {
  const artifactInput = toArtifactToolEntry(partInput);

  if (Option.isNone(artifactInput)) {
    return;
  }

  entries.push({
    kind: "artifact",
    key: `tool-${toolCallId}`,
    messageId,
    title: Option.getOrElse(
      artifactInput.value.title.pipe(
        Option.orElse(() => artifactInput.value.filename)
      ),
      () => "Artifact"
    ),
  });
}

function pushInlineDataArtifactEntry(
  entries: ChatSessionEntry[],
  partData: Parameters<typeof toInlineDataArtifact>[0],
  messageId: string,
  partIndex: number
) {
  const inlineArtifact = toInlineDataArtifact(partData);

  if (Option.isNone(inlineArtifact)) {
    return;
  }

  entries.push({
    kind: "artifact",
    key: `data-${messageId}-${partIndex}`,
    messageId,
    title: Option.getOrElse(inlineArtifact.value.title, () => "Artifact"),
  });
}

const HTTP_URL_PATTERN = /\bhttps?:\/\/[^\s<>"'`]+/giu;

function extractUrls(text: string) {
  const matches = text.match(HTTP_URL_PATTERN) ?? [];

  return matches.flatMap((match) => {
    const url = trimUrlPunctuation(match);

    try {
      return new URL(url).hostname.includes(".") ? [url] : [];
    } catch {
      return [];
    }
  });
}

function pushLinkEntry(
  entries: ChatSessionEntry[],
  seenUrls: Set<string>,
  {
    key,
    messageId,
    title,
    url,
  }: {
    key: string;
    messageId: string;
    title: string;
    url: string;
  }
) {
  const normalizedUrl = url.trim();

  if (!/^https?:\/\//iu.test(normalizedUrl) || seenUrls.has(normalizedUrl)) {
    return;
  }

  seenUrls.add(normalizedUrl);
  entries.push({
    key: `link-${key}`,
    kind: "link",
    messageId,
    title: title.trim() === "" ? normalizedUrl : title,
    url: normalizedUrl,
  });
}

function pushTextLinks(
  entries: ChatSessionEntry[],
  seenUrls: Set<string>,
  text: string,
  messageId: string,
  partIndex: number
) {
  for (const url of extractUrls(text)) {
    pushLinkEntry(entries, seenUrls, {
      key: `${messageId}-${partIndex}-${url}`,
      messageId,
      title: url,
      url,
    });
  }
}

function pushWebToolLinks(
  entries: ChatSessionEntry[],
  seenUrls: Set<string>,
  part: MessagePart,
  messageId: string
) {
  if (part.type === "tool-web_search") {
    Option.map(toWebSearchToolOutput(part.output), (output) => {
      for (const [resultIndex, result] of output.results.entries()) {
        pushLinkEntry(entries, seenUrls, {
          key: `${part.toolCallId}-${resultIndex}`,
          messageId,
          title: result.title,
          url: result.url,
        });
      }
    });

    return;
  }

  if (part.type === "tool-web_read") {
    const outputUrl = Option.flatMap(
      toWebReadToolOutput(part.output),
      (output) => output.url
    );

    const requestedUrl = toWebReadToolUrl(part.input);

    const resolvedUrl = Option.getOrElse(outputUrl, () =>
      Option.getOrNull(requestedUrl)
    );

    if (resolvedUrl === null) {
      return;
    }

    pushLinkEntry(entries, seenUrls, {
      key: part.toolCallId,
      messageId,
      title: resolvedUrl,
      url: resolvedUrl,
    });
  }
}

function pushSourceUrlEntry(
  entries: ChatSessionEntry[],
  seenUrls: Set<string>,
  part: Extract<UIMessage["parts"][number], { type: "source-url" }>,
  messageId: string,
  partIndex: number
) {
  const sourceUrl = Option.fromNullishOr(part.url).pipe(
    Option.filter((candidateUrl) => candidateUrl.length > 0)
  );

  if (Option.isNone(sourceUrl)) {
    return;
  }

  pushLinkEntry(entries, seenUrls, {
    key: `${messageId}-${partIndex}`,
    messageId,
    title: Option.match(Option.fromNullishOr(part.title), {
      onNone: () => sourceUrl.value,
      onSome: (sourceTitle) =>
        sourceTitle === "" ? sourceUrl.value : sourceTitle,
    }),
    url: sourceUrl.value,
  });
}

function pushFilePartEntry(
  entries: ChatSessionEntry[],
  partMedia: { mediaType?: string; filename?: string; url?: string },
  messageId: string,
  partIndex: number
) {
  const fileMediaType = Option.fromNullishOr(partMedia.mediaType);
  entries.push({
    kind: Option.match(fileMediaType, {
      onNone: () => "file" as const,
      onSome: (mediaType) => classifyMediaEntry(mediaType),
    }),
    key: `file-${messageId}-${partIndex}`,
    messageId,
    title: Option.match(Option.fromNullishOr(partMedia.filename), {
      onNone: () => "Attachment",
      onSome: (filename) => (filename.length === 0 ? "Attachment" : filename),
    }),
  });
}

function extractMessageSessionEntries(message: UIMessage) {
  const entries: ChatSessionEntry[] = [];
  const seenUrls = new Set<string>();

  for (const [partIndex, part] of message.parts.entries()) {
    if (isToolUIPart(part)) {
      if (
        part.type === "tool-create_artifact" &&
        part.state === "output-available"
      ) {
        pushCreateArtifactEntry(
          entries,
          part.input,
          message.id,
          part.toolCallId
        );
      }

      pushWebToolLinks(entries, seenUrls, part, message.id);
      continue;
    }

    if (part.type === "data-artifact") {
      pushInlineDataArtifactEntry(entries, part.data, message.id, partIndex);
      continue;
    }

    if (part.type === "source-url") {
      pushSourceUrlEntry(entries, seenUrls, part, message.id, partIndex);
      continue;
    }

    if (part.type === "file") {
      pushFilePartEntry(entries, part, message.id, partIndex);
      continue;
    }

    if (part.type === "text") {
      pushTextLinks(entries, seenUrls, part.text, message.id, partIndex);
    }
  }

  return entries;
}

const messageEntryCache = new WeakMap<UIMessage, readonly ChatSessionEntry[]>();

function getMessageSessionEntries(message: UIMessage) {
  let cached = messageEntryCache.get(message);

  if (cached === undefined) {
    cached = extractMessageSessionEntries(message);
    messageEntryCache.set(message, cached);
  }

  return cached;
}

function collectSessionEntries(messages: readonly UIMessage[]) {
  const entries: ChatSessionEntry[] = [];
  const seenUrls = new Set<string>();

  for (const message of messages) {
    for (const entry of getMessageSessionEntries(message)) {
      if (entry.url !== undefined) {
        if (seenUrls.has(entry.url)) {
          continue;
        }

        seenUrls.add(entry.url);
      }

      entries.push(entry);
    }
  }

  return entries;
}

function resolveSelectedKind(
  selectedKind: SessionEntryKind | null,
  entriesByKind: ReadonlyMap<SessionEntryKind, readonly ChatSessionEntry[]>
) {
  if (selectedKind === null) {
    return null;
  }

  return (entriesByKind.get(selectedKind)?.length ?? 0) > 0
    ? selectedKind
    : null;
}

function SessionEntryIcon({ entry }: { entry: ChatSessionEntry }) {
  if (entry.kind === "artifact") {
    return <PackageIcon className="text-muted-foreground size-3.5" />;
  }

  if (entry.kind === "image") {
    return <ImageIcon className="text-muted-foreground size-3.5" />;
  }

  if (entry.kind === "video") {
    return <FilmIcon className="text-muted-foreground size-3.5" />;
  }

  if (entry.kind === "audio") {
    return <MusicIcon className="text-muted-foreground size-3.5" />;
  }

  if (entry.kind === "link") {
    return <LinkIcon className="text-muted-foreground size-3.5" />;
  }

  return <FileIcon className="text-muted-foreground size-3.5" />;
}

function SessionEntryRow({
  entry,
  onJumpToMessage,
}: {
  entry: ChatSessionEntry;
  onJumpToMessage?: ((messageId: string) => void) | undefined;
}) {
  const rowContent = (
    <>
      <span className="bg-muted flex size-6 shrink-0 items-center justify-center rounded-md">
        <SessionEntryIcon entry={entry} />
      </span>
      <span className="min-w-0 flex-1 truncate font-medium">{entry.title}</span>
      {entry.url !== undefined && (
        <ExternalLinkIcon
          aria-hidden="true"
          className="text-muted-foreground size-3 shrink-0"
        />
      )}
    </>
  );

  const rowClassName =
    "hover:bg-muted focus-visible:ring-ring flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none";

  if (entry.url !== undefined) {
    return (
      <a
        className={rowClassName}
        href={entry.url}
        rel="noreferrer noopener"
        target="_blank"
      >
        {rowContent}
      </a>
    );
  }

  return (
    <button
      className={rowClassName}
      onClick={() => {
        if (onJumpToMessage !== undefined) {
          onJumpToMessage(entry.messageId);

          return;
        }

        scrollToSessionMessage(entry.messageId);
      }}
      type="button"
    >
      {rowContent}
    </button>
  );
}

function SessionKindFilterBar({
  onSelectKind,
  entriesByKind,
  selectedKind,
}: {
  selectedKind: SessionEntryKind | null;
  entriesByKind: ReadonlyMap<SessionEntryKind, readonly ChatSessionEntry[]>;
  onSelectKind: (kind: SessionEntryKind | null) => void;
}) {
  return (
    <div className="border-border bg-background divide-border mx-2 mb-2 flex items-stretch divide-x overflow-hidden rounded-lg border">
      {ENTRY_KIND_ORDER.map((entryKind) => {
        const kindEntries = entriesByKind.get(entryKind) ?? [];
        const kindCount = kindEntries.length;
        const isActive = selectedKind === entryKind;
        const isDisabled = kindCount === 0;
        const [sampleEntry] = kindEntries;

        const sampleEntryForIcon =
          sampleEntry ??
          ({
            kind: entryKind,
            key: `unused-${entryKind}`,
            messageId: "",
            title: "",
          } satisfies ChatSessionEntry);

        let stateClass =
          "text-muted-foreground hover:bg-muted/50 hover:text-foreground";

        if (isDisabled) {
          stateClass = "cursor-not-allowed opacity-40";
        } else if (isActive) {
          stateClass = "bg-muted text-foreground";
        }

        return (
          <button
            aria-label={`${ENTRY_KIND_LABELS[entryKind]} (${kindCount})`}
            aria-pressed={isActive}
            className={`focus-visible:ring-ring flex h-8 flex-1 items-center justify-center transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset ${stateClass}`}
            disabled={isDisabled}
            key={entryKind}
            onClick={() => {
              onSelectKind(isActive ? null : entryKind);
            }}
            type="button"
          >
            <SessionEntryIcon entry={sampleEntryForIcon} />
          </button>
        );
      })}
    </div>
  );
}

export default function ChatSessionPanel({
  messages,
  mobileOpen = false,
  onCloseMobile,
  onJumpToMessage,
}: {
  messages: readonly UIMessage[];
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  /** Lets the transcript expand its message window before jumping to a
   * message that may be sliced out of the rendered window. */
  onJumpToMessage?: ((messageId: string) => void) | undefined;
}) {
  const [selectedKind, setSelectedKind] = useState<SessionEntryKind | null>(
    null
  );

  const { isRightCollapsed: isCollapsed, toggleRight } = useChatSidebarLayout();
  const drawerRef = useRef<HTMLElement>(null);
  useMobileDrawerFocus({
    drawerRef,
    isOpen: mobileOpen,
    onClose: () => {
      onCloseMobile?.();
    },
  });

  const closeMobileFromResize = useEffectEvent(() => {
    onCloseMobile?.();
  });

  useEffect(() => {
    const desktopQuery = window.matchMedia("(min-width: 64rem)");

    const closeOnDesktop = () => {
      if (mobileOpen && desktopQuery.matches) {
        closeMobileFromResize();
      }
    };

    closeOnDesktop();
    desktopQuery.addEventListener("change", closeOnDesktop);

    return () => {
      desktopQuery.removeEventListener("change", closeOnDesktop);
    };
  }, [mobileOpen]);

  const sessionEntries = useMemo(
    () => collectSessionEntries(messages),
    [messages]
  );

  const entriesByKind = useMemo(() => {
    const grouped = new Map<SessionEntryKind, ChatSessionEntry[]>();

    for (const entry of sessionEntries) {
      const kindEntries = grouped.get(entry.kind);

      if (kindEntries === undefined) {
        grouped.set(entry.kind, [entry]);
      } else {
        kindEntries.push(entry);
      }
    }

    return grouped;
  }, [sessionEntries]);

  const resolvedSelectedKind = resolveSelectedKind(selectedKind, entriesByKind);

  const visibleEntries =
    resolvedSelectedKind === null
      ? sessionEntries
      : (entriesByKind.get(resolvedSelectedKind) ?? []);

  const visibleKindOrder: readonly SessionEntryKind[] =
    resolvedSelectedKind === null ? ENTRY_KIND_ORDER : [resolvedSelectedKind];

  function handleSessionJump(messageId: string) {
    if (onJumpToMessage === undefined) {
      scrollToSessionMessage(messageId);
    } else {
      onJumpToMessage(messageId);
    }

    if (mobileOpen) {
      onCloseMobile?.();
    }
  }

  const collapseToggle = (
    <Button
      aria-label={
        isCollapsed ? "Expand session files" : "Collapse session files"
      }
      className="hidden lg:inline-flex"
      onClick={() => {
        playInteractionCue("toggle", { emphasis: "subtle" });
        toggleRight();
      }}
      size="icon-xs"
      variant="ghost"
    >
      {isCollapsed ? <PanelRightOpenIcon /> : <PanelRightCloseIcon />}
      <span className="sr-only">Toggle session files</span>
    </Button>
  );

  const panelVisibilityClass = isCollapsed ? "flex lg:hidden" : "flex";

  return (
    <>
      {isCollapsed && (
        <aside
          aria-label="Session files"
          className="bg-sidebar border-border/70 hidden h-full w-11 shrink-0 flex-col items-center border-l py-2 lg:flex"
        >
          {collapseToggle}
        </aside>
      )}
      <button
        aria-hidden={!mobileOpen}
        aria-label="Close session files"
        className={`fixed inset-0 z-40 bg-black/40 transition-opacity duration-200 lg:hidden ${
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={onCloseMobile}
        tabIndex={mobileOpen ? 0 : -1}
        type="button"
      />
      <aside
        aria-label="Session files"
        aria-modal={mobileOpen ? true : undefined}
        className={`bg-sidebar border-border/70 h-full w-64 shrink-0 flex-col border-l max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-50 max-lg:shadow-xl max-lg:transition max-lg:duration-300 max-lg:ease-out ${panelVisibilityClass} ${
          mobileOpen
            ? "max-lg:visible max-lg:translate-x-0"
            : "max-lg:pointer-events-none max-lg:invisible max-lg:translate-x-full"
        }`}
        ref={drawerRef}
        role={mobileOpen ? "dialog" : undefined}
        tabIndex={mobileOpen ? -1 : undefined}
      >
        <div className="flex items-center justify-between px-3 pt-3 pb-2">
          <div className="flex items-center gap-1">
            {collapseToggle}
            <h2 className="text-foreground text-base leading-snug font-semibold tracking-tight">
              Session files
            </h2>
          </div>
          <button
            aria-label="Close session files"
            className="hover:bg-muted hover:text-foreground focus-visible:ring-ring -m-1 rounded-md p-2 transition-colors focus-visible:ring-2 focus-visible:outline-none lg:hidden"
            onClick={onCloseMobile}
            type="button"
          >
            <XIcon className="size-3.5" />
          </button>
        </div>
        <SessionKindFilterBar
          entriesByKind={entriesByKind}
          onSelectKind={setSelectedKind}
          selectedKind={resolvedSelectedKind}
        />
        <div className="flex-1 space-y-4 overflow-y-auto overscroll-none scroll-smooth px-2 pb-2">
          {visibleKindOrder.map((entryKind) => {
            const kindEntries = entriesByKind.get(entryKind) ?? [];

            if (kindEntries.length === 0) {
              return null;
            }

            return (
              <section key={entryKind}>
                <div className="flex items-center justify-between px-2 pb-1.5">
                  <h3 className="text-foreground text-sm font-semibold tracking-tight">
                    {ENTRY_KIND_LABELS[entryKind]}
                  </h3>
                  <span className="text-muted-foreground font-mono text-xs tabular-nums">
                    {kindEntries.length}
                  </span>
                </div>
                <div className="space-y-0.5">
                  {kindEntries.map((entry) => (
                    <SessionEntryRow
                      entry={entry}
                      key={entry.key}
                      onJumpToMessage={handleSessionJump}
                    />
                  ))}
                </div>
              </section>
            );
          })}
          {visibleEntries.length === 0 && (
            <div className="border-border/80 bg-background/60 mx-2 mt-4 flex flex-col items-center rounded-lg border border-dashed px-4 py-7 text-center">
              <FolderOpenIcon
                aria-hidden="true"
                className="text-muted-foreground/70 size-5"
              />
              <p className="text-muted-foreground mt-2 text-xs">
                {resolvedSelectedKind === null
                  ? "No session files yet"
                  : `No ${ENTRY_KIND_LABELS[resolvedSelectedKind].toLowerCase()} yet`}
              </p>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
