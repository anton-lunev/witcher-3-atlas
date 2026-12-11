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
  // The first definition's, for the row; the filters match any of `categories`.
  readonly category: string;
  readonly categories: ReadonlyArray<string>;
  readonly quality: number | undefined;
  readonly icon: ItemIconFile | undefined;
  readonly level: number | undefined;
  readonly levelMax: number | undefined;
  readonly setTag: ItemSetTag | undefined;
  readonly expansion: Expansion | undefined;
  // Each definition's expansion, undefined for the base game.
  readonly expansions: ReadonlyArray<Expansion | undefined>;
  // Every definition is a quest's item, which the tab leaves to the journal.
  readonly quest: boolean;
  readonly craftedBy: ReadonlyArray<CatalogItem>;
  readonly rewardOf: ReadonlyArray<QuestRef>;
  // The quests that hand it to Geralt or put it in the world, and whether a quest the atlas cannot
  // name does so (docs/data-sources.md, Quest givers).
  readonly givenBy: ReadonlyArray<QuestRef>;
  readonly placedBy: ReadonlyArray<QuestRef>;
  readonly unnamedQuest: "given" | "placed" | undefined;
  // Any definition: known from the start, an account reward; every definition never given.
  readonly known: boolean;
  readonly account: boolean;
  readonly notGiven: boolean;
}

export interface QuestRef {
  readonly id: QuestId;
  readonly titleStringId?: StringId;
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
    const list = groups.get(item.nameStringId);
    if (list === undefined) groups.set(item.nameStringId, [item]);
    else list.push(item);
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
    const questsOf = (ids: ReadonlyArray<QuestId>, except: ReadonlyArray<QuestRef> = []) =>
      [...new Set(ids)]
        .filter((id) => !except.some((quest) => quest.id === id))
        .map((id) => quests.get(id) ?? { id });
    const rewardOf = questsOf(items.flatMap((item) => item.rewardOf ?? []));
    // Each definition drops its own repeats; across definitions a quest still names one group.
    const givenBy = questsOf(
      items.flatMap((item) => item.givenBy ?? []),
      rewardOf,
    );
    const placedBy = questsOf(
      items.flatMap((item) => item.placedBy ?? []),
      [...rewardOf, ...givenBy],
    );
    entries.set(nameStringId, {
      nameStringId,
      category: first.category,
      categories: [...new Set(items.map(({ category }) => category))],
      quality: items.find((item) => item.quality !== undefined)?.quality,
      icon: items.find((item) => item.icon !== undefined)?.icon,
      level: low,
      levelMax: high === undefined || high === low ? undefined : high,
      setTag: items.find((item) => item.setTag !== undefined)?.setTag,
      expansion: first.expansion,
      expansions: [...new Set(items.map(({ expansion }) => expansion))],
      quest: items.every((item) => item.quest === true),
      craftedBy,
      rewardOf,
      givenBy,
      placedBy,
      unnamedQuest:
        rewardOf.length + givenBy.length + placedBy.length > 0
          ? undefined
          : items.some((item) => item.unnamedQuest === "given")
            ? "given"
            : items.some((item) => item.unnamedQuest === "placed")
              ? "placed"
              : undefined,
      known: items.some((item) => item.known === true),
      account: items.some((item) => item.account === true),
      notGiven: items.every((item) => item.notGiven !== undefined),
    });
  }
  return entries;
});

// What the item view says of a name the search file does not hold.
export const catalogEntry = (catalog: ItemCatalogFile, name: StringId): CatalogEntry | undefined =>
  entriesOf(catalog).get(name);

// The names the Items tab adds: catalogue names without a search row, less those whose every
// definition is a quest's item, which the tab leaves to the journal as the search file does.
const addedOf = memoize((catalog: ItemCatalogFile) =>
  memoize((search: SearchFile): ReadonlyArray<CatalogEntry> => {
    const listed = new Set(search.items.map(({ nameStringId }) => nameStringId));
    return [...entriesOf(catalog).values()].filter(
      (entry) => !listed.has(entry.nameStringId) && !entry.quest,
    );
  }),
);

export const addedEntries = (
  catalog: ItemCatalogFile,
  search: SearchFile,
): ReadonlyArray<CatalogEntry> => addedOf(catalog)(search);

const merged = new WeakMap<StringsFile, WeakMap<StringsFile, StringsFile>>();

// The page's own texts, with the catalogue's only where the page has none: a name the page's
// locale holds is never replaced by another locale's.
export function withCatalogStrings(
  page: StringsFile | undefined,
  catalog: StringsFile,
): StringsFile {
  if (page === undefined) return catalog;
  const known = merged.get(page)?.get(catalog);
  if (known !== undefined) return known;
  const result: StringsFile = {
    locale: page.locale,
    strings: { ...catalog.strings, ...page.strings },
  };
  merged.set(page, (merged.get(page) ?? new WeakMap()).set(catalog, result));
  return result;
}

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
    if (
      filters.category !== ALL_CATEGORIES &&
      !entry.categories.some((category) => browseCategory(category) === filters.category)
    )
      return [];
    if (
      filters.expansion !== "all" &&
      !entry.expansions.some((expansion) => (expansion ?? "base") === filters.expansion)
    )
      return [];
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

interface LastList {
  readonly added: ReadonlyArray<CatalogRow>;
  readonly key: string;
  readonly rows: ReadonlyArray<ListRow>;
}
const lastLists = new WeakMap<ReadonlyArray<BrowseRow>, LastList>();

// The tab's list: the map rows and the added rows the Source choice keeps, in the Sort's order.
// Kept per input lists, so "Show more" sorts nothing again.
export function listRows(
  map: ReadonlyArray<BrowseRow>,
  added: ReadonlyArray<CatalogRow>,
  source: ItemSource,
  sort: BrowseFilters["sort"],
  language: string | undefined,
): ReadonlyArray<ListRow> {
  const key = `${source} ${sort} ${language ?? ""}`;
  const last = lastLists.get(map);
  if (last?.added === added && last.key === key) return last.rows;
  const fromMap = source === "none" ? [] : map.map((row) => ({ _tag: "map" as const, row }));
  const fromCatalog =
    source === "map" ? [] : added.map((row) => ({ _tag: "catalog" as const, row }));
  const rows =
    fromCatalog.length === 0 ? fromMap : sorted([...fromMap, ...fromCatalog], sort, language);
  lastLists.set(map, { added, key, rows });
  return rows;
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
export const addedCategories = memoize(
  (entries: ReadonlyArray<CatalogEntry>): ReadonlyArray<string> => [
    ...new Set(entries.flatMap(({ categories }) => categories)),
  ],
);
export const addedSets = memoize(
  (entries: ReadonlyArray<CatalogEntry>): ReadonlyArray<ItemSetTag> => [
    ...new Set(entries.flatMap(({ setTag }) => setTag ?? [])),
  ],
);
