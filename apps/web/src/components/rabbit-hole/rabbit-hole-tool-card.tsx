import {
  Tool,
  ToolContent,
  ToolErrorDisplay,
  ToolHeader,
} from "@curio/ui/components/ai-elements/tool";
import { Button } from "@curio/ui/components/button";
import type { ToolUIPart } from "ai";
import { Option } from "effect";
import { RabbitIcon, TriangleAlertIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { toolFailureMessage } from "@/utils/chat-error-state";
import { toStartRabbitHoleOutput } from "@/utils/chat-schemas";
import type { StartRabbitHoleOutputView } from "@/utils/chat-schemas";
import {
  aggregateToolStates,
  groupedToolTitle,
} from "@/utils/chat-tool-groups";
import { openRabbitHole, takeRabbitHoleAutoOpen } from "@/utils/rabbit-hole-ui";

function rabbitHoleSessionInfo(part: ToolUIPart): {
  readonly isReady: boolean;
  readonly sessionId: string | null;
  readonly view: StartRabbitHoleOutputView | null;
} {
  const output =
    part.state === "output-available"
      ? toStartRabbitHoleOutput(part.output)
      : Option.none();
  const view = Option.getOrNull(output);
  const sessionId = Option.getOrNull(view?.sessionId ?? Option.none());
  return {
    isReady: view?.status === "ready" && sessionId !== null,
    sessionId,
    view,
  };
}

function RabbitHoleCardBody({
  alive,
  isReady,
  onOpen,
  part,
  sessionId,
  view,
}: {
  alive: boolean | null;
  isReady: boolean;
  onOpen: (sessionId: string) => void;
  part: ToolUIPart;
  sessionId: string | null;
  view: StartRabbitHoleOutputView | null;
}) {
  const hasFailure =
    part.state === "output-error" || part.state === "output-denied";
  if (hasFailure) {
    return (
      <ToolErrorDisplay>
        {toolFailureMessage(part, {
          denied: "The Rabbit Hole was not approved.",
          error: "The Rabbit Hole could not be opened.",
        })}
      </ToolErrorDisplay>
    );
  }
  if (view === null) {
    if (part.state === "output-available") {
      return (
        <p className="text-muted-foreground text-xs">
          The Rabbit Hole response could not be read.
        </p>
      );
    }
    return (
      <p className="text-muted-foreground flex items-center gap-2 text-xs">
        <RabbitIcon className="size-3.5 animate-pulse" />
        Summoning a disposable browser session…
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-muted-foreground text-xs">{view.message}</p>
      {isReady && alive === true && (
        <Button
          onClick={() => {
            if (sessionId !== null) {
              onOpen(sessionId);
            }
          }}
          size="sm"
          variant="outline"
        >
          <RabbitIcon data-icon="inline-start" />
          Open Rabbit Hole
        </Button>
      )}
      {isReady && alive === false && (
        <p className="text-muted-foreground text-xs">
          This session has ended and its raw trail was discarded.
        </p>
      )}
      {!isReady && (
        <p className="text-destructive flex items-start gap-1.5 text-xs">
          <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
          Rabbit Hole is unavailable on this machine.
        </p>
      )}
    </div>
  );
}

/**
 * Watches one streamed Rabbit Hole call from outside the collapsible card.
 * `ToolContent` mounts only when expanded, so this must always be mounted for
 * auto-open and session-existence checks to run while the card is collapsed.
 */
function RabbitHoleSessionWatcher({
  onAlive,
  part,
}: {
  onAlive: (toolCallId: string, alive: boolean) => void;
  part: ToolUIPart;
}) {
  const { sessionId } = rabbitHoleSessionInfo(part);

  useEffect(() => {
    if (sessionId === null) {
      return;
    }
    const id: string = sessionId;
    let cancelled = false;

    async function checkSession(): Promise<void> {
      try {
        const response = await fetch(
          `/api/rabbit-hole/${encodeURIComponent(id)}`,
          { credentials: "include" }
        );
        if (cancelled) {
          return;
        }
        onAlive(part.toolCallId, response.ok);
        if (response.ok && takeRabbitHoleAutoOpen(id)) {
          openRabbitHole(id);
        }
      } catch {
        if (!cancelled) {
          onAlive(part.toolCallId, false);
        }
      }
    }

    void checkSession();
    return () => {
      cancelled = true;
    };
  }, [onAlive, part.toolCallId, sessionId]);

  return null;
}

function RabbitHoleCallBody({
  alive,
  part,
}: {
  alive: boolean | null;
  part: ToolUIPart;
}) {
  const { isReady, sessionId, view } = rabbitHoleSessionInfo(part);
  return (
    <RabbitHoleCardBody
      alive={alive}
      isReady={isReady}
      onOpen={openRabbitHole}
      part={part}
      sessionId={sessionId}
      view={view}
    />
  );
}

/** The Director's summon card, collapsing repeated summons into one row. */
export function RabbitHoleToolCard({
  parts,
}: {
  parts: readonly ToolUIPart[];
}) {
  const [firstPart] = parts;
  const [aliveByCall, setAliveByCall] = useState<
    Readonly<Record<string, boolean | null>>
  >({});
  const recordAlive = useCallback(
    (toolCallId: string, alive: boolean): void => {
      setAliveByCall((current) =>
        current[toolCallId] === alive
          ? current
          : { ...current, [toolCallId]: alive }
      );
    },
    []
  );
  if (firstPart === undefined) {
    return null;
  }

  return (
    <>
      {parts.map((part) => (
        <RabbitHoleSessionWatcher
          key={part.toolCallId}
          onAlive={recordAlive}
          part={part}
        />
      ))}
      <Tool defaultOpen={false} key={firstPart.toolCallId}>
        <ToolHeader
          state={aggregateToolStates(parts)}
          title={groupedToolTitle("Rabbit Hole", parts.length)}
          type={firstPart.type}
        />
        <ToolContent>
          {parts.map((part, partIndex) => (
            <div
              className={
                partIndex > 0 ? "border-border/70 border-t pt-3" : undefined
              }
              key={part.toolCallId}
            >
              <RabbitHoleCallBody
                alive={aliveByCall[part.toolCallId] ?? null}
                part={part}
              />
            </div>
          ))}
        </ToolContent>
      </Tool>
    </>
  );
}
