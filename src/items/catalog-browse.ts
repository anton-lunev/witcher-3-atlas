// No browser import: the unit tests run this module in Node.
import { Schema } from "effect";
import { memoize } from "effect/Function";
import { Atom } from "effect/reactivity";
import { namedItemText } from "../data/names.ts";
import type {
  CatalogItem,
  Expansion,
  ItemCatalogFile,
  ItemIconFile,
  ItemSetTag,
  QuestId,
  SearchFile,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import { matchesFilter } from "../quests/model.ts";
import {
  ALL_CATEGORIES,
  type BrowseFilters,
  type BrowseRow,
  browseCategory,
  collatorOf,
  matchesLevel,
  matchesQuality,
} from "./browse.ts";

// docs/ui.md section 6.25, Source: every item, the items with places on the map (a search row,
// its own places or a placed diagram's), or the catalogue's items without one.
export const ItemSource = Schema.Literals(["all", "map", "none"]);
export type ItemSource = typeof ItemSource.Type;

// Kept for the visit, as the tab's other tools are, and apart from them so a stored filter set
// stays as it was.
export const itemSourceAtom = Atom.make<ItemSource>("all").pipe(Atom.keepAlive);

// One name of the catalogue that the search file has no row for: every definition of that name,
// folded as the search file folds a shared name (docs/data-sources.md, Search index).
export interface CatalogEntry {
  readonly nameStringId: StringId;
  readonly category: string;
  readonly quality: number | undefined;
  readonly icon: ItemIconFile | undefined;
  readonly level: number | undefined;
  readonly levelMax: number | undefined;
  readonly setTag: ItemSetTag | undefined;
  readonly expansion: Expansion | undefined;
  // A container's pool or a stock table may give it, but no fixed place does.
  readonly randomLoot: boolean;
  readonly craftedBy: ReadonlyArray<CatalogItem>;
  readonly rewardOf: ReadonlyArray<{ readonly id: QuestId; readonly titleStringId?: StringId }>;
}

export interface CatalogRow {
  readonly entry: CatalogEntry;
  readonly name: string;
}

export type ListRow =
  | { readonly _tag: "map"; readonly row: BrowseRow }
  | { readonly _tag: "catalog"; readonly row: CatalogRow };

const entriesOf = memoize((catalog: ItemCatalogFile): ReadonlyMap<StringId, CatalogEntry> => {
  const byId = new Map(catalog.items.map((item) => [item.id, item]));
  const quests = new Map(catalog.quests.map((quest) => [quest.id, quest]));
  const groups = new Map<StringId, Array<CatalogItem>>();
  for (const item of catalog.items) {
    if (item.nameStringId === undefined) continue;
    groups.set(item.nameStringId, [...(groups.get(item.nameStringId) ?? []), item]);
  }
  const entries = new Map<StringId, CatalogEntry>();
  for (const [nameStringId, items] of groups) {
    const first = items[0];
    if (first === undefined) continue;
    const levels = items.flatMap(({ level }) => (level === undefined ? [] : [level]));
    const highs = items.flatMap(({ level, levelMax }) => levelMax ?? level ?? []);
    const low = levels.length === 0 ? undefined : Math.min(...levels);
    const high = highs.length === 0 ? undefined : Math.max(...highs);
    const craftedBy = [...new Set(items.flatMap((item) => item.craftedBy ?? []))].flatMap(
      (id) => byId.get(id) ?? [],
    );
    const rewardOf = [...new Set(items.flatMap((item) => item.rewardOf ?? []))].map(
      (id) => quests.get(id) ?? { id },
    );
    entries.set(nameStringId, {
      nameStringId,
      category: first.category,
      quality: items.find((item) => item.quality !== undefined)?.quality,
      icon: items.find((item) => item.icon !== undefined)?.icon,
      level: low,
      levelMax: high === undefined || high === low ? undefined : high,
      setTag: items.find((item) => item.setTag !== undefined)?.setTag,
      expansion: first.expansion,
      randomLoot: items.some((item) => item.onMap === true),
      craftedBy,
      rewardOf,
    });
  }
  return entries;
});

// What the item view says of a name the search file does not hold.
export const catalogEntry = (catalog: ItemCatalogFile, name: StringId): CatalogEntry | undefined =>
  entriesOf(catalog).get(name);

// The names the Items tab adds: catalogue names without a search row and not a quest's item,
// which the tab leaves to the journal, as the search file leaves out its quest-only items.
const addedOf = memoize((catalog: ItemCatalogFile) =>
  memoize((search: SearchFile): ReadonlyArray<CatalogEntry> => {
    const listed = new Set(search.items.map(({ nameStringId }) => nameStringId));
    const quest = new Set(
      catalog.items.flatMap((item) => (item.quest === true ? (item.nameStringId ?? []) : [])),
    );
    return [...entriesOf(catalog).values()].filter(
      (entry) => !listed.has(entry.nameStringId) && !quest.has(entry.nameStringId),
    );
  }),
);

export const addedEntries = (
  catalog: ItemCatalogFile,
  search: SearchFile,
): ReadonlyArray<CatalogEntry> => addedOf(catalog)(search);

interface LastRows {
  readonly search: SearchFile;
  readonly strings: StringsFile | undefined;
  readonly key: string;
  readonly rows: ReadonlyArray<CatalogRow>;
}
const lastRows = new WeakMap<ItemCatalogFile, LastRows>();

// The added names that pass the tab's filters, unsorted. Kept per catalogue like browseRows.
export function catalogRows(
  catalog: ItemCatalogFile,
  search: SearchFile,
  filters: BrowseFilters,
  strings: StringsFile | undefined,
): ReadonlyArray<CatalogRow> {
  const key = JSON.stringify(filters);
  const last = lastRows.get(catalog);
  if (last?.search === search && last.strings === strings && last.key === key) return last.rows;
  const rows = addedEntries(catalog, search).flatMap((entry): ReadonlyArray<CatalogRow> => {
    if (filters.category !== ALL_CATEGORIES && browseCategory(entry.category) !== filters.category)
      return [];
    if (filters.expansion !== "all" && (entry.expansion ?? "base") !== filters.expansion) return [];
    if (!matchesQuality(entry, filters.quality)) return [];
    if (!matchesLevel(entry, filters.levelFrom, filters.levelTo)) return [];
    const name = namedItemText(strings, entry.nameStringId);
    if (name === undefined || !matchesFilter(name, filters.text)) return [];
    return [{ entry, name }];
  });
  lastRows.set(catalog, { search, strings, key, rows });
  return rows;
}

const levelOf = (row: ListRow) => (row._tag === "map" ? row.row.item.level : row.row.entry.level);

// The tab's list: the map rows and the added rows the Source choice keeps, in the Sort's order.
export function listRows(
  map: ReadonlyArray<BrowseRow>,
  added: ReadonlyArray<CatalogRow>,
  source: ItemSource,
  sort: BrowseFilters["sort"],
  language: string | undefined,
): ReadonlyArray<ListRow> {
  const fromMap = source === "none" ? [] : map.map((row) => ({ _tag: "map" as const, row }));
  const fromCatalog =
    source === "map" ? [] : added.map((row) => ({ _tag: "catalog" as const, row }));
  if (fromCatalog.length === 0) return fromMap;
  return sorted([...fromMap, ...fromCatalog], sort, language);
}

function sorted(
  rows: ReadonlyArray<ListRow>,
  sort: BrowseFilters["sort"],
  language: string | undefined,
): ReadonlyArray<ListRow> {
  const collator = collatorOf(language);
  const byName = (one: ListRow, other: ListRow) => collator.compare(one.row.name, other.row.name);
  if (sort === "name") return rows.toSorted(byName);
  return rows.toSorted((one, other) => {
    const a = levelOf(one);
    const b = levelOf(other);
    if (a !== b) return a === undefined ? 1 : b === undefined ? -1 : a - b;
    return byName(one, other);
  });
}

// The categories and sets the added names hold, for the tab's Selects.
export const addedCategories = (entries: ReadonlyArray<CatalogEntry>): ReadonlyArray<string> => [
  ...new Set(entries.map(({ category }) => category)),
];
export const addedSets = (entries: ReadonlyArray<CatalogEntry>): ReadonlyArray<ItemSetTag> => [
  ...new Set(entries.flatMap(({ setTag }) => setTag ?? [])),
];
