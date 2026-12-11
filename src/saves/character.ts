// No browser import: the unit tests run this module in Node.
import type { ItemId, SaveItem, StringsFile } from "../data/schema.ts";
import { namedItemText, textOf } from "../data/names.ts";
import {
  type BrowseCategory,
  browseCategory,
  CATEGORY_ORDER,
  OTHER_CATEGORY,
} from "../items/browse.ts";
import type { TipItem } from "../ui/ItemList.tsx";

export interface CharacterRow {
  readonly id: ItemId;
  // Undefined for an item the atlas does not know yet: it shows by its game name.
  readonly item: TipItem | undefined;
  readonly name: string;
  readonly quantity: number;
}

export interface CharacterGroup {
  readonly category: BrowseCategory;
  readonly rows: ReadonlyArray<CharacterRow>;
}

const ORDER: ReadonlyArray<BrowseCategory> = [...CATEGORY_ORDER, OTHER_CATEGORY];

// The name a row shows: the item's name, else its kind word; undefined hides the row. An item the
// game never names (a scabbard, the hair) is one its own inventory never lists either.
export function rowName(
  id: ItemId,
  item: TipItem | undefined,
  strings: StringsFile | undefined,
): string | undefined {
  if (item === undefined) return id;
  return namedItemText(strings, item.nameStringId) ?? textOf(strings, item.kindStringId);
}

// One row per item, rows of one name added up, grouped by the Items tab's categories in its order
// and sorted by name within each (docs/ui.md 6.26).
export function characterGroups(
  rows: ReadonlyArray<SaveItem>,
  items: ReadonlyMap<ItemId, TipItem>,
  strings: StringsFile | undefined,
  compare: (one: string, other: string) => number,
): ReadonlyArray<CharacterGroup> {
  const quantities = new Map<ItemId, number>();
  for (const { item, quantity } of rows) {
    quantities.set(item, (quantities.get(item) ?? 0) + quantity);
  }
  const groups = new Map<BrowseCategory, Array<CharacterRow>>();
  for (const [id, quantity] of quantities) {
    const item = items.get(id);
    const name = rowName(id, item, strings);
    if (name === undefined) continue;
    const category = browseCategory(item?.category);
    const group = groups.get(category) ?? [];
    group.push({ id, item, name, quantity });
    groups.set(category, group);
  }
  return ORDER.flatMap((category) => {
    const group = groups.get(category);
    return group === undefined
      ? []
      : [{ category, rows: group.toSorted((one, other) => compare(one.name, other.name)) }];
  });
}
