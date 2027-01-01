import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@curio/ui/components/alert-dialog";

export function DeleteChatDialog({
  deleteTargetTitle,
  isDeletingChat,
  onCancel,
  onConfirm,
  onOpenChange,
  open,
}: {
  deleteTargetTitle: string | null;
  isDeletingChat: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  return (
    <AlertDialog onOpenChange={onOpenChange} open={open}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            {deleteTargetTitle === null
              ? "Delete this chat?"
              : `Delete “${deleteTargetTitle}”?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            The conversation and its messages are removed permanently.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeletingChat} onClick={onCancel}>
            Keep the chat
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
            pending={isDeletingChat}
          >
            {isDeletingChat ? "Deleting…" : "Delete chat"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
