// No browser import: the unit tests run this module in Node.
import type {
  Expansion,
  ItemCatalogFile,
  ItemSetTag,
  LootFile,
  SearchFile,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import {
  type BrowseCategory,
  type BrowseFilters,
  type BrowseRow,
  NO_FILTERS,
  browseCategory,
  browseRows,
} from "./browse.ts";
import {
  type CatalogRow,
  type ItemSource,
  type ListRow,
  catalogEntry,
  catalogRows,
  listRows,
} from "./catalog-browse.ts";
import { lootWays } from "./loot-ways.ts";
import { findSources } from "./sources.ts";

// What tells a row apart from the other rows of its name and kind (docs/ui.md section 6.25, Rows).
export type Distinction =
  | { readonly _tag: "expansion"; readonly expansion: Expansion }
  | { readonly _tag: "category"; readonly category: BrowseCategory }
  | { readonly _tag: "quality"; readonly quality: number }
  | { readonly _tag: "set"; readonly set: ItemSetTag }
  | { readonly _tag: "level"; readonly level: number; readonly levelMax: number | undefined }
  | { readonly _tag: "region"; readonly regions: ReadonlyArray<number> }
  | { readonly _tag: "variant"; readonly number: number };

export interface RowName {
  readonly distinction: ReadonlyArray<Distinction>;
  // The names the row stands for: its own, then those of the rows nothing tells apart from it.
  readonly names: ReadonlyArray<StringId>;
}

export interface RowNames {
  readonly of: (name: StringId) => RowName;
  // The rows another row stands for, left out of the list.
  readonly hidden: ReadonlySet<StringId>;
}

export const rowId = (row: ListRow): StringId =>
  row._tag === "map" ? row.row.item.nameStringId : row.row.entry.nameStringId;

interface Facts {
  readonly name: StringId;
  readonly expansion: Expansion | undefined;
  readonly category: string | undefined;
  readonly quality: number | undefined;
  readonly setTag: ItemSetTag | undefined;
  readonly level: number | undefined;
  readonly levelMax: number | undefined;
  readonly regions: ReadonlyArray<number> | undefined;
}

const mapFacts = (file: SearchFile, { item }: BrowseRow): Facts => ({
  name: item.nameStringId,
  expansion: item.expansion,
  category: item.category,
  quality: item.quality,
  setTag: item.setTag,
  level: item.level,
  levelMax: item.levelMax,
  regions: [
    ...new Set(
      [...item.sold, ...item.found, ...item.picked, ...(item.mayHold ?? [])].flatMap(
        (at) => file.spots[at]?.region ?? [],
      ),
    ),
  ].toSorted((a, b) => a - b),
});

const catalogFacts = ({ entry }: CatalogRow): Facts => ({
  name: entry.nameStringId,
  expansion: entry.expansion,
  category: entry.category,
  quality: entry.quality,
  setTag: entry.setTag,
  level: entry.level,
  levelMax: entry.levelMax,
  regions: undefined,
});

// The ladder (owner ruling, 2026-12-12): the facts a player can see, in the order they are tried.
const LADDER: ReadonlyArray<(row: Facts) => Distinction | undefined> = [
  (row) => ({ _tag: "expansion", expansion: row.expansion ?? "base" }),
  (row) => ({ _tag: "category", category: browseCategory(row.category) }),
  // The game reads an item with no quality as common.
  (row) => ({ _tag: "quality", quality: row.quality ?? 1 }),
  (row) => (row.setTag === undefined ? undefined : { _tag: "set", set: row.setTag }),
  (row) =>
    row.level === undefined
      ? undefined
      : { _tag: "level", level: row.level, levelMax: row.levelMax },
  (row) =>
    row.regions === undefined || row.regions.length === 0
      ? undefined
      : { _tag: "region", regions: row.regions },
];

const keyOf = (value: Distinction | undefined): string => JSON.stringify(value ?? null);

function groupBy<A>(values: ReadonlyArray<A>, key: (value: A) => string): Array<Array<A>> {
  const groups = new Map<string, Array<A>>();
  for (const value of values) {
    const known = groups.get(key(value));
    if (known === undefined) groups.set(key(value), [value]);
    else known.push(value);
  }
  return [...groups.values()];
}

const byNumber = (one: StringId, other: StringId) => Number(one) - Number(other);

const SOLE: ReadonlyArray<Distinction> = [];

interface LastNames {
  readonly catalog: ItemCatalogFile | undefined;
  readonly loot: LootFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly names: RowNames;
}
const lastNames = new WeakMap<SearchFile, LastNames>();

// How every row of the tab is named, over the whole list so a row's name never follows the
// filters: rows of one text and kind are told apart by the ladder's first fact that splits them,
// else numbered as variants; rows whose item views are equal are one row (owner ruling,
// 2026-12-12). Without the loot file two views can't be shown equal, so no row stands for another.
export function rowNames(
  file: SearchFile,
  catalog: ItemCatalogFile | undefined,
  loot: LootFile | undefined,
  strings: StringsFile | undefined,
): RowNames {
  const last = lastNames.get(file);
  if (
    last !== undefined &&
    last.catalog === catalog &&
    last.loot === loot &&
    last.strings === strings
  )
    return last.names;
  const facts = [
    ...browseRows(file, NO_FILTERS, strings, undefined).map((row) => ({
      kind: "map",
      text: row.name,
      facts: mapFacts(file, row),
    })),
    ...(catalog === undefined ? [] : catalogRows(catalog, file, NO_FILTERS, strings)).map(
      (row) => ({
        kind: "catalog",
        text: row.name,
        facts: catalogFacts(row),
      }),
    ),
  ];
  const named = new Map<StringId, RowName>();
  const hidden = new Set<StringId>();
  const viewOf = (name: StringId): string => {
    if (loot === undefined) return name;
    const { name: _found, ...found } = findSources(file, name) ?? { name };
    const entry = catalog === undefined ? undefined : catalogEntry(catalog, name);
    const { nameStringId: _entry, ...rest } = entry ?? { nameStringId: name };
    return JSON.stringify({ found, entry: rest, ways: lootWays(loot, name, catalog) });
  };
  const settle = (
    cluster: ReadonlyArray<Facts>,
    step: number,
    parts: ReadonlyArray<Distinction>,
  ) => {
    const ladder = LADDER[step];
    if (cluster.length > 1 && ladder !== undefined) {
      const subs = groupBy(cluster, (row) => keyOf(ladder(row)));
      if (subs.length === 1) {
        settle(cluster, step + 1, parts);
        return;
      }
      for (const sub of subs) {
        const value = sub[0] === undefined ? undefined : ladder(sub[0]);
        settle(sub, step + 1, value === undefined ? parts : [...parts, value]);
      }
      return;
    }
    const views = groupBy(cluster, (row) => viewOf(row.name));
    views.forEach((same, index) => {
      const names = same.map((row) => row.name);
      const distinction =
        views.length > 1 ? [...parts, { _tag: "variant" as const, number: index + 1 }] : parts;
      for (const name of names) named.set(name, { distinction, names });
      for (const name of names.slice(1)) hidden.add(name);
    });
  };
  for (const group of groupBy(facts, (row) => `${row.kind} ${row.text}`)) {
    if (group.length < 2) continue;
    settle(
      group.map((row) => row.facts).toSorted((one, other) => byNumber(one.name, other.name)),
      0,
      SOLE,
    );
  }
  const names: RowNames = {
    of: (name) => named.get(name) ?? { distinction: SOLE, names: [name] },
    hidden,
  };
  lastNames.set(file, { catalog, loot, strings, names });
  return names;
}

const NO_MAP_ROWS: ReadonlyArray<BrowseRow> = [];
const NO_CATALOG_ROWS: ReadonlyArray<CatalogRow> = [];
const shownRows = new WeakMap<
  ReadonlyArray<ListRow>,
  { hidden: ReadonlySet<StringId>; rows: ReadonlyArray<ListRow> }
>();

// The tab's list (docs/ui.md section 6.25): the rows the filters and Source keep, in the Sort's
// order, less the rows another row stands for.
export function tabRows(
  file: SearchFile,
  catalog: ItemCatalogFile | undefined,
  loot: LootFile | undefined,
  strings: StringsFile | undefined,
  filters: BrowseFilters,
  source: ItemSource,
  language: string | undefined,
): ReadonlyArray<ListRow> {
  // First, so its whole-list reads never displace the filtered lists kept below.
  const { hidden } = rowNames(file, catalog, loot, strings);
  const map =
    source === "none" ? NO_MAP_ROWS : browseRows(file, filters, strings, language, catalog);
  const added =
    source === "map" || catalog === undefined
      ? NO_CATALOG_ROWS
      : catalogRows(catalog, file, filters, strings);
  const rows = listRows(map, added, source, filters.sort, language);
  if (hidden.size === 0) return rows;
  const known = shownRows.get(rows);
  if (known?.hidden === hidden) return known.rows;
  const shown = rows.filter((row) => !hidden.has(rowId(row)));
  shownRows.set(rows, { hidden, rows: shown });
  return shown;
}
