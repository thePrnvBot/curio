// oxlint-disable jsx-a11y/prefer-tag-over-role -- a command palette is a custom listbox/option surface by definition
import type { IndexedPaletteItem } from "./palette-types";

export function PaletteOption({
  isActive,
  item,
  onHover,
  onSelect,
}: {
  isActive: boolean;
  item: IndexedPaletteItem;
  onHover: (index: number) => void;
  onSelect: () => void;
}) {
  return (
    <button
      aria-selected={isActive}
      className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors duration-75 ${
        isActive
          ? "bg-secondary text-foreground"
          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
      }`}
      id={`command-item-${item.index}`}
      onClick={onSelect}
      onPointerEnter={() => {
        onHover(item.index);
      }}
      role="option"
      tabIndex={-1}
      type="button"
    >
      <span className="text-muted-foreground flex size-6 shrink-0 items-center justify-center [&_svg]:size-4">
        {item.icon}
      </span>
      <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
      {item.hint === undefined ? null : (
        <span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
          {item.hint}
        </span>
      )}
    </button>
  );
}
