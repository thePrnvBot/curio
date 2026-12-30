import { ChatAttachment } from "@curio/ui/components/ai-elements/attachments";
import type { ChatAttachmentData } from "@curio/ui/components/ai-elements/attachments";
import { Option } from "effect";


type InlineMediaPlan =
  | { readonly kind: "audio"; readonly url: string }
  | { readonly kind: "document" }
  | { readonly kind: "image"; readonly label: string; readonly url: string }
  | { readonly kind: "video"; readonly url: string };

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
    const videoPlan: InlineMediaPlan = { kind: "video", url: playableUrl };

    return Option.some<InlineMediaPlan>(videoPlan);
  }

  if (mediaType.startsWith("audio/")) {
    const audioPlan: InlineMediaPlan = { kind: "audio", url: playableUrl };

    return Option.some<InlineMediaPlan>(audioPlan);
  }

  return Option.none<InlineMediaPlan>();
}

function toInlineMediaPlan(fileEntry: ChatAttachmentData) {
  const classifiedPlan: Option.Option<InlineMediaPlan> = Option.fromNullishOr(
    fileEntry.url
  ).pipe(
    Option.flatMap((playableUrl) =>
      Option.fromNullishOr(fileEntry.mediaType).pipe(
        Option.flatMap((mediaType) =>
          toPlayableMediaPlan({
            filename: Option.fromNullishOr(fileEntry.filename),
            mediaType,
            playableUrl,
          })
        )
      )
    )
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

  switch (mediaPlan.kind) {
    case "image": {
      return (
        <img
          alt={mediaPlan.label}
          className="h-auto max-h-80 w-auto max-w-full rounded-lg border md:max-w-md"
          decoding="async"
          loading="lazy"
          src={mediaPlan.url}
        />
      );
    }

    case "video": {
      return (
        <video
          className="max-h-80 w-full max-w-md rounded-lg border"
          controls
          src={mediaPlan.url}
        >
          <track kind="captions" />
        </video>
      );
    }

    case "audio": {
      return (
        <audio className="w-full max-w-md" controls>
          <track kind="captions" />
          <source src={mediaPlan.url} />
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
