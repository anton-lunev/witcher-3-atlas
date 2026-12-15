import type { ItemScaling, SearchFile, SearchItem, StringId } from "../data/schema.ts";

// Where an item's level follows the player's (docs/data-sources.md, Item tooltip, Main stat and
// required level). A saved copy is fixed, so only a place that gives the item can scale it.
export type AutoLevel =
  | { readonly _tag: "everywhere" }
  | { readonly _tag: "range"; readonly min: number; readonly max: number }
  // In a merchant's stock every `Autogen` item takes the player's level, range or not.
  | { readonly _tag: "bought" };

export function autoLevel(item: SearchItem | undefined, stock = false): AutoLevel | undefined {
  const gear = item?.gear;
  if (!item || !gear) return undefined;
  const where = [gear.autogen?.where, ...(gear.variants ?? []).map((each) => each.autogen?.where)];
  if (where.includes("everywhere")) return { _tag: "everywhere" };
  if (!where.includes("range") && !where.includes("merchants")) return undefined;
  if (stock || item.level === undefined) return { _tag: "bought" };
  return { _tag: "range", min: item.level, max: item.levelMax ?? item.level };
}

export function autoLevelOf(
  file: SearchFile | undefined,
  name: StringId | undefined,
  stock = false,
): AutoLevel | undefined {
  if (!file || name === undefined) return undefined;
  return autoLevel(
    file.items.find((each) => each.nameStringId === name),
    stock,
  );
}

// The tooltip's own facts, for a card whose item may have no search row.
export function cardAutoLevel(
  scaling: ItemScaling | undefined,
  levels: { readonly level?: number | undefined; readonly levelMax?: number | undefined },
  stock: boolean,
): AutoLevel | undefined {
  if (!scaling) return undefined;
  if (scaling.where === "everywhere") return { _tag: "everywhere" };
  if (stock || levels.level === undefined) return { _tag: "bought" };
  return { _tag: "range", min: levels.level, max: levels.levelMax ?? levels.level };
}
