import { withCatalogStrings } from "../items/catalog-browse.ts";
import { useItemCatalog } from "../items/useItemCatalog.ts";
import type { ItemId, StringsFile } from "../data/schema.ts";
import type { TipItem } from "../ui/ItemList.tsx";
import { namedItems, unnamedIn } from "./model.ts";

// The card's items with names: the item catalogue loads only when the loot file leaves one unnamed.
export function useNamedItems(
  ids: ReadonlyArray<ItemId>,
  loot: ReadonlyMap<ItemId, TipItem>,
  strings: StringsFile | undefined,
  enabled = true,
): { readonly items: ReadonlyMap<ItemId, TipItem>; readonly strings: StringsFile | undefined } {
  const catalog = useItemCatalog(enabled && ids.some((id) => unnamedIn(loot, id)));
  const ready = catalog._tag === "ready" ? catalog : undefined;
  return {
    items: namedItems(ids, loot, ready?.catalog),
    strings: ready === undefined ? strings : withCatalogStrings(strings, ready.strings),
  };
}
