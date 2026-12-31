"use client";

import { cjk } from "@streamdown/cjk";
import { cn } from "cn";
import { memo } from "react";
import type { ComponentProps } from "react";
import { Streamdown } from "streamdown";
import type { Components } from "streamdown";

import { streamdownCodePlugin } from "./streamdown-code-plugin";
import { MarkdownTable } from "./table";

export type MessageResponseProps = ComponentProps<typeof Streamdown>;

const streamdownPlugins = { cjk, code: streamdownCodePlugin };

const SAFE_IMAGE_PREFIXES = ["data:", "blob:"] as const;

/**
 * Render only local/inline markdown images. Remote images in model output are
 * a tracking-beacon vector (the browser loads them without a click), so drop
 * any `src` that is not a `data:` or `blob:` URL. The document CSP in
 * `apps/web` is a second layer with `img-src 'self' data: blob:`.
 */
type SafeMarkdownImageProps = Omit<ComponentProps<"img">, "ref"> & {
  readonly node?: unknown;
};

export function SafeMarkdownImage({
  alt,
  node: _node,
  src,
}: SafeMarkdownImageProps) {
  if (src === undefined || src === "") {
    return null;
  }

  const isSafe = SAFE_IMAGE_PREFIXES.some((prefix) => src.startsWith(prefix));

  if (!isSafe) {
    return null;
  }

  return (
    <img
      alt={alt ?? ""}
      className="h-auto max-w-full"
      decoding="async"
      loading="lazy"
      src={src}
    />
  );
}

const streamdownComponents: Components = {
  img: SafeMarkdownImage,
  table: MarkdownTable,
};

export const MessageResponse = memo(
  ({ className, components, ...props }: MessageResponseProps) => (
    <Streamdown
      data-slot="message-response"
      className={cn(
        "size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
        className
      )}
      components={{ ...streamdownComponents, ...components }}
      plugins={streamdownPlugins}
      {...props}
    />
  ),
  (prevProps, nextProps) =>
    prevProps.children === nextProps.children &&
    nextProps.isAnimating === prevProps.isAnimating
);

MessageResponse.displayName = "MessageResponse";
