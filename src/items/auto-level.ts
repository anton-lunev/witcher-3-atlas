import { Schema } from "effect";
import type { CatalogItem, ItemScaling, SearchFile, SearchItem, StringId } from "../data/schema.ts";

// Where an item's level follows the player's (docs/data-sources.md, Item tooltip, Main stat and
// required level). A saved copy is fixed, so only a place that gives the item can scale it.
export type AutoLevel =
  | { readonly _tag: "everywhere" }
  | { readonly _tag: "range"; readonly min: number; readonly max: number }
  // In a merchant's stock every `Autogen` item takes the player's level, range or not.
  | { readonly _tag: "bought" };

export function autoLevel(item: SearchItem | undefined): AutoLevel | undefined {
  const gear = item?.gear;
  if (!item || !gear) return undefined;
  const where = [gear.autogen?.where, ...(gear.variants ?? []).map((each) => each.autogen?.where)];
  if (where.includes("everywhere")) return { _tag: "everywhere" };
  if (!where.includes("range") && !where.includes("merchants")) return undefined;
  return entryAutoLevel({ ...item, scales: "range" });
}

export function autoLevelOf(
  file: SearchFile | undefined,
  name: StringId | undefined,
): AutoLevel | undefined {
  if (!file || name === undefined) return undefined;
  return autoLevel(file.items.find((each) => each.nameStringId === name));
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

// A catalogue row: its definitions' `scales`, the levels the row shows (docs/data-sources.md, Item
// catalogue, Scaling).
export function entryAutoLevel(entry: {
  readonly scales?: CatalogItem["scales"];
  readonly level?: number | undefined;
  readonly levelMax?: number | undefined;
}): AutoLevel | undefined {
  if (entry.scales === undefined) return undefined;
  if (entry.scales === "everywhere" || entry.level === undefined) return { _tag: "everywhere" };
  return { _tag: "range", min: entry.level, max: entry.levelMax ?? entry.level };
}

// The All items filter (docs/ui.md section 6.25.2). Absent lists every item.
export const AutoLevelChoice = Schema.Literals(["only", "fixed"]);
export type AutoLevelChoice = typeof AutoLevelChoice.Type;

// "Fixed level only" keeps the items that have a level and keep it: an item with no level, such
// as a potion, has none to keep.
export function matchesAutoLevel(
  scale: AutoLevel | undefined,
  level: number | undefined,
  choice: AutoLevelChoice | undefined,
): boolean {
  if (choice === undefined) return true;
  if (choice === "only") return scale !== undefined;
  return scale === undefined && level !== undefined;
}
