import type { ToolUIPart } from "ai";

const ACTIVE_TOOL_STATES: ReadonlySet<ToolUIPart["state"]> = new Set([
  "approval-requested",
  "approval-responded",
  "input-streaming",
  "input-available",
]);

/**
 * A grouped card summarizes several calls of the same tool, so its header
 * shows an in-flight state while any call is still running, then the worst
 * terminal outcome, and only reports success when every call succeeded.
 */
export function aggregateToolStates(
  parts: readonly ToolUIPart[]
): ToolUIPart["state"] {
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const state = parts[index]?.state;
    if (state !== undefined && ACTIVE_TOOL_STATES.has(state)) {
      return state;
    }
  }
  if (parts.some((part) => part.state === "output-error")) {
    return "output-error";
  }
  if (parts.some((part) => part.state === "output-denied")) {
    return "output-denied";
  }
  return "output-available";
}

export function groupedToolTitle(title: string, count: number): string {
  return count > 1 ? `${title} x${count}` : title;
}
