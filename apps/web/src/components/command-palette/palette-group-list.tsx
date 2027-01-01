// oxlint-disable jsx-a11y/prefer-tag-over-role -- a command palette is a custom listbox/option surface by definition
import type { VisiblePaletteGroup } from "./palette-filter";
import { PaletteOption } from "./palette-option";
import type { IndexedPaletteItem, PaletteItem } from "./palette-types";

export function PaletteGroupList({
  groups,
  onHoverItem,
  onSelectItem,
  query,
  safeActiveIndex,
}: {
  groups: readonly VisiblePaletteGroup[];
  onHoverItem: (item: IndexedPaletteItem) => void;
  onSelectItem: (item: PaletteItem) => void;
  query: string;
  safeActiveIndex: number;
}) {
  if (groups.length === 0) {
    const trimmedQuery = query.trim();

    return (
      <p className="text-muted-foreground px-2.5 py-8 text-center text-sm break-words">
        {trimmedQuery === ""
          ? "Nothing available right now."
          : `No matches for “${trimmedQuery}”`}
      </p>
    );
  }

  return (
    <>
      {groups.map(({ group, items: groupItems }) => (
        <div
          aria-labelledby={`command-group-${group}`}
          key={group}
          role="group"
        >
          <p
            className="section-label px-2.5 pt-2 pb-1.5"
            id={`command-group-${group}`}
          >
            {group}
          </p>
          {groupItems.map((item) => (
            <PaletteOption
              isActive={item.index === safeActiveIndex}
              item={item}
              key={item.id}
              onHover={() => {
                onHoverItem(item);
              }}
              onSelect={() => {
                onSelectItem(item);
              }}
            />
          ))}
        </div>
      ))}
    </>
  );
}
