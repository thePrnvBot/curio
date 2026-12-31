import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";

function subscribeToPlatform() {
  return () => null;
}

function getPlatformShortcut() {
  return /Mac|iPhone|iPad|iPod/u.test(navigator.platform) ? "⌘K" : "Ctrl K";
}

function getServerShortcut() {
  return "Ctrl K";
}

export function usePlatformShortcutLabel() {
  return useSyncExternalStore(
    subscribeToPlatform,
    getPlatformShortcut,
    getServerShortcut
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="border-border bg-muted text-muted-foreground rounded border px-1 py-0.5 font-mono text-xs leading-none">
      {children}
    </kbd>
  );
}
