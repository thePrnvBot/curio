import {
  Attachments,
  ChatAttachment,
} from "@curio/ui/components/ai-elements/attachments";
import {
  PromptInputHeader,
  usePromptInputAttachments,
} from "@curio/ui/components/ai-elements/prompt-input";
import type { AttachmentsContext } from "@curio/ui/components/ai-elements/prompt-input";

function toChatAttachmentData(stagedFile: AttachmentsContext["files"][number]) {
  return {
    filename: stagedFile.filename,
    id: stagedFile.id,
    mediaType: stagedFile.mediaType,
    url: stagedFile.url,
  };
}

/**
 * Attachment strip above the prompt textarea. Only mounts the header addon
 * when attachments exist — an always-on header leaves a phantom padded strip
 * between the top border and the textarea.
 */
export function PromptInputAttachmentsDisplay() {
  const stagedAttachments = usePromptInputAttachments();

  if (stagedAttachments.files.length === 0) {
    return null;
  }

  return (
    <PromptInputHeader aria-label="Staged attachments">
      <Attachments>
        {stagedAttachments.files.map((stagedFile) => (
          <ChatAttachment
            attachment={toChatAttachmentData(stagedFile)}
            key={stagedFile.id}
            onRemove={(attachmentId) => {
              stagedAttachments.remove(attachmentId);
            }}
          />
        ))}
      </Attachments>
    </PromptInputHeader>
  );
}
