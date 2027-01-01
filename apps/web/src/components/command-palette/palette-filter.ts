import {
  filterPaletteEntries,
  paletteGroupOrder,
} from "@/utils/command-palette";

import type { IndexedPaletteItem, PaletteItem } from "./palette-types";

export interface VisiblePaletteGroup {
  readonly group: string;
  readonly items: readonly IndexedPaletteItem[];
}

export function visiblePaletteItems(
  items: readonly PaletteItem[],
  pathname: string,
  query: string
) {
  const visible: IndexedPaletteItem[] = [];

  for (const group of paletteGroupOrder(pathname)) {
    const groupItems = filterPaletteEntries(
      items.filter((item) => item.group === group),
      query
    );

    for (const item of groupItems) {
      visible.push({ ...item, index: visible.length });
    }
  }

  return visible;
}

export function visiblePaletteGroups(
  items: readonly IndexedPaletteItem[],
  pathname: string
) {
  return paletteGroupOrder(pathname).flatMap((group) => {
    const groupItems = items.filter((item) => item.group === group);

    return groupItems.length > 0 ? [{ group, items: groupItems }] : [];
  });
}
