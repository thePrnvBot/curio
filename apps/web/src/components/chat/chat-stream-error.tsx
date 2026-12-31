import { Button } from "@curio/ui/components/button";
import { RefreshCwIcon, TriangleAlertIcon } from "lucide-react";

export function ChatStreamError({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}) {
  return (
    <div
      className="border-destructive/30 bg-destructive/5 mt-2 flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
      role="alert"
    >
      <p className="text-destructive flex min-w-0 items-start gap-2 text-sm leading-5">
        <TriangleAlertIcon
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0"
        />
        <span className="min-w-0 break-words">{message}</span>
      </p>
      <Button
        className="shrink-0 self-end sm:self-auto"
        onClick={onRetry}
        size="sm"
        variant="outline"
      >
        <RefreshCwIcon aria-hidden="true" />
        Try again
      </Button>
    </div>
  );
}
