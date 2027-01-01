import { ChatAttachment } from "@curio/ui/components/ai-elements/attachments";
import type { ChatAttachmentData } from "@curio/ui/components/ai-elements/attachments";
import { Option } from "effect";
import { useState } from "react";

type InlineMediaPlan =
  | { readonly kind: "audio"; readonly label: string; readonly url: string }
  | { readonly kind: "document" }
  | { readonly kind: "image"; readonly label: string; readonly url: string }
  | { readonly kind: "video"; readonly label: string; readonly url: string };

function toPlayableMediaPlan({
  filename,
  mediaType,
  playableUrl,
}: {
  readonly filename: Option.Option<string>;
  readonly mediaType: string;
  readonly playableUrl: string;
}) {
  if (mediaType.startsWith("image/")) {
    const imagePlan: InlineMediaPlan = {
      kind: "image",
      label: Option.getOrElse(filename, () => "Image attachment"),
      url: playableUrl,
    };

    return Option.some<InlineMediaPlan>(imagePlan);
  }

  if (mediaType.startsWith("video/")) {
    const videoPlan: InlineMediaPlan = {
      kind: "video",
      label: Option.getOrElse(filename, () => "Video attachment"),
      url: playableUrl,
    };

    return Option.some<InlineMediaPlan>(videoPlan);
  }

  if (mediaType.startsWith("audio/")) {
    const audioPlan: InlineMediaPlan = {
      kind: "audio",
      label: Option.getOrElse(filename, () => "Audio attachment"),
      url: playableUrl,
    };

    return Option.some<InlineMediaPlan>(audioPlan);
  }

  return Option.none<InlineMediaPlan>();
}

function toInlineMediaPlan(fileEntry: ChatAttachmentData) {
  const classifiedPlan: Option.Option<InlineMediaPlan> = Option.fromNullishOr(
    fileEntry.url
  ).pipe(
    Option.flatMap((rawUrl) => {
      const playableUrl = rawUrl.trim();

      return playableUrl.length === 0
        ? Option.none<InlineMediaPlan>()
        : Option.fromNullishOr(fileEntry.mediaType).pipe(
            Option.flatMap((mediaType) =>
              toPlayableMediaPlan({
                filename: Option.fromNullishOr(fileEntry.filename),
                mediaType,
                playableUrl,
              })
            )
          );
    })
  );

  const documentPlan: InlineMediaPlan = { kind: "document" };

  const resolvedPlan: InlineMediaPlan = Option.getOrElse(
    classifiedPlan,
    () => documentPlan
  );

  return resolvedPlan;
}

export function InlineFilePartView({
  fileEntry,
}: {
  fileEntry: ChatAttachmentData;
}) {
  const mediaPlan = toInlineMediaPlan(fileEntry);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const markFailed = (url: string) => {
    setFailedUrl(url);
  };

  if (
    mediaPlan.kind !== "document" &&
    failedUrl !== null &&
    failedUrl === mediaPlan.url
  ) {
    const failedState =
      fileEntry.state === "uploading" || fileEntry.state === "processing"
        ? fileEntry.state
        : "error";

    const failedEntry: ChatAttachmentData =
      mediaPlan.kind === "image"
        ? {
            ...fileEntry,
            mediaType: "application/octet-stream",
            state: failedState,
          }
        : { ...fileEntry, state: failedState };

    return <ChatAttachment attachment={failedEntry} />;
  }

  switch (mediaPlan.kind) {
    case "image": {
      return (
        <img
          alt={mediaPlan.label}
          className="h-auto max-h-80 w-auto max-w-full rounded-lg border md:max-w-md"
          decoding="async"
          loading="lazy"
          onError={() => {
            markFailed(mediaPlan.url);
          }}
          src={mediaPlan.url}
        />
      );
    }

    case "video": {
      return (
        <video
          aria-label={mediaPlan.label}
          className="h-auto max-h-80 w-full max-w-md rounded-lg border object-contain"
          controls
          onError={() => {
            markFailed(mediaPlan.url);
          }}
          playsInline
          preload="metadata"
          src={mediaPlan.url}
        >
          <track kind="captions" />
        </video>
      );
    }

    case "audio": {
      return (
        <audio
          aria-label={mediaPlan.label}
          className="w-full max-w-md"
          controls
          onError={() => {
            markFailed(mediaPlan.url);
          }}
          preload="metadata"
          src={mediaPlan.url}
        >
          <track kind="captions" />
        </audio>
      );
    }

    case "document": {
      return <ChatAttachment attachment={fileEntry} />;
    }

    default: {
      return <ChatAttachment attachment={fileEntry} />;
    }
  }
}
