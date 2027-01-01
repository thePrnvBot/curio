import type { KeyboardEvent } from "react";

export function createKeyDownHandler(deps: {
  onRunActive: () => void;
  safeActiveIndex: number;
  setActiveIndex: (next: number) => void;
  visibleCount: number;
}) {
  return (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }

    const { onRunActive, safeActiveIndex, setActiveIndex, visibleCount } = deps;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex(
        visibleCount === 0 ? 0 : (safeActiveIndex + 1) % visibleCount
      );

      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(
        visibleCount === 0
          ? 0
          : (safeActiveIndex - 1 + visibleCount) % visibleCount
      );

      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);

      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(Math.max(visibleCount - 1, 0));

      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      onRunActive();
    }
  };
}
