"use client";

import {
  Attachment,
  AttachmentActions,
  AttachmentAction,
  AttachmentContent,
  AttachmentMedia,
  AttachmentTitle,
} from "@curio/ui/components/attachment";
import { cn } from "cn";
import { FileTextIcon, XIcon } from "lucide-react";
import { useState } from "react";
import type { ComponentProps } from "react";

export interface ChatAttachmentData {
  readonly id?: string;
  readonly filename?: string | undefined;
  readonly mediaType?: string;
  readonly state?: ComponentProps<typeof Attachment>["state"];
  readonly url?: string;
}

export type AttachmentsProps = ComponentProps<"div">;

export const Attachments = ({ className, ...props }: AttachmentsProps) => (
  <div
    data-slot="attachments"
    className={cn("flex flex-wrap items-center gap-2", className)}
    {...props}
  />
);

export type ChatAttachmentProps = ComponentProps<typeof Attachment> & {
  attachment: ChatAttachmentData;
  onRemove?: (id: string) => void;
};

export const ChatAttachment = ({
  attachment,
  onRemove,
  className,
  children,
  ...props
}: ChatAttachmentProps) => {
  const isImage = attachment.mediaType?.startsWith("image/") ?? false;
  const attachmentId = attachment.id ?? attachment.filename ?? "attachment";
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const imageFailed =
    failedUrl !== null && failedUrl.length > 0 && failedUrl === attachment.url;

  const canShowImage =
    isImage &&
    !imageFailed &&
    attachment.url !== undefined &&
    attachment.url !== "";

  const baseState = attachment.state ?? "done";
  const state = imageFailed && baseState === "done" ? "error" : baseState;

  return (
    <Attachment className={cn("relative", className)} state={state} {...props}>
      {children ?? (
        <>
          <AttachmentMedia variant={isImage ? "image" : "icon"}>
            {canShowImage ? (
              <img
                alt={attachment.filename ?? "Attachment"}
                className="size-full object-cover"
                decoding="async"
                loading="lazy"
                onError={() => {
                  setFailedUrl(attachment.url ?? null);
                }}
                src={attachment.url}
              />
            ) : (
              <FileTextIcon />
            )}
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>
              {attachment.filename ?? "Attachment"}
            </AttachmentTitle>
          </AttachmentContent>
          {onRemove && (
            <AttachmentActions>
              <AttachmentAction
                aria-label={`Remove ${attachment.filename ?? "attachment"}`}
                onClick={() => {
                  onRemove(attachmentId);
                }}
                type="button"
              >
                <XIcon />
              </AttachmentAction>
            </AttachmentActions>
          )}
        </>
      )}
    </Attachment>
  );
};
