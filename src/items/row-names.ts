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
import { hasAutoLevel } from "./auto-level.ts";
import { lootWays } from "./loot-ways.ts";
import { findSources } from "./sources.ts";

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
  readonly names: ReadonlyArray<StringId>;
}

export interface RowNames {
  readonly of: (name: StringId) => RowName;
  readonly candidates: ReadonlyArray<ListRow>;
  readonly hidden: ReadonlySet<StringId>;
}

export const rowId = (row: ListRow): StringId =>
  row._tag === "map" ? row.row.item.nameStringId : row.row.entry.nameStringId;

interface Facts {
  readonly autoLevel: boolean;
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
  autoLevel: hasAutoLevel(item),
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
  autoLevel: hasAutoLevel(entry),
  name: entry.nameStringId,
  expansion: entry.expansion,
  category: entry.category,
  quality: entry.quality,
  setTag: entry.setTag,
  level: entry.level,
  levelMax: entry.levelMax,
  regions: undefined,
});

const LADDER: ReadonlyArray<(row: Facts) => Distinction | undefined> = [
  (row) => ({ _tag: "expansion", expansion: row.expansion ?? "base" }),
  (row) => ({ _tag: "category", category: browseCategory(row.category) }),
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
// The set and the tab can be mounted together on a phone. Each keeps its own result.
const mapNames = new WeakMap<SearchFile, LastNames>();

// Name the unfiltered list once so narrowing never renumbers a row.
// Without loot, two otherwise identical views could still have different drops.
export function rowNames(
  file: SearchFile,
  catalog: ItemCatalogFile | undefined,
  loot: LootFile | undefined,
  strings: StringsFile | undefined,
): RowNames {
  const cache = catalog === undefined && loot === undefined ? mapNames : lastNames;
  const last = cache.get(file);
  if (
    last !== undefined &&
    last.catalog === catalog &&
    last.loot === loot &&
    last.strings === strings
  )
    return last.names;
  const rows: Array<ListRow> = [
    ...browseRows(file, NO_FILTERS, strings, undefined).map((row) => ({
      _tag: "map" as const,
      row,
    })),
    ...(catalog === undefined ? [] : catalogRows(catalog, file, NO_FILTERS, strings)).map(
      (row) => ({ _tag: "catalog" as const, row }),
    ),
  ];
  const named = new Map<StringId, RowName>();
  const hidden = new Set<StringId>();
  const viewOf = (name: StringId): string => {
    if (loot === undefined) return name;
    const source = findSources(file, name);
    const { name: _found, ...found } = source ?? { name };
    const entry = catalog === undefined ? undefined : catalogEntry(catalog, name);
    const { nameStringId: _entry, ...rest } = entry ?? { nameStringId: name };
    const { creatures, ...ways } = lootWays(loot, name, catalog);
    // A creature's React key and the order of pins are invisible. Monster uncertainty still needs table IDs.
    return JSON.stringify({
      found: { ...found, sources: source?.sources.map(({ at, how }) => `${how} ${at}`).toSorted() },
      entry: rest,
      ways,
      creatures: creatures.map(({ table: _key, ...line }) => line),
    });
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
    const views = groupBy(cluster, (row) => `${row.autoLevel} ${viewOf(row.name)}`);
    views.forEach((same, index) => {
      const names = same.map((row) => row.name);
      const distinction =
        views.length > 1 ? [...parts, { _tag: "variant" as const, number: index + 1 }] : parts;
      for (const name of names) named.set(name, { distinction, names });
      for (const name of names.slice(1)) hidden.add(name);
    });
  };
  for (const group of groupBy(rows, (row) => `${row._tag} ${row.row.name}`)) {
    if (group.length < 2) continue;
    const facts = group.map((row) =>
      row._tag === "map" ? mapFacts(file, row.row) : catalogFacts(row.row),
    );
    settle(
      facts.toSorted((one, other) => byNumber(one.name, other.name)),
      0,
      SOLE,
    );
  }
  const names: RowNames = {
    // Only a name ending in ")" can collide with a translated distinction in either locale.
    candidates: rows.filter(
      (row) => !hidden.has(rowId(row)) && (named.has(rowId(row)) || row.row.name.endsWith(")")),
    ),
    of: (name) => named.get(name) ?? { distinction: SOLE, names: [name] },
    hidden,
  };
  cache.set(file, { catalog, loot, strings, names });
  return names;
}

const NO_MAP_ROWS: ReadonlyArray<BrowseRow> = [];
const NO_CATALOG_ROWS: ReadonlyArray<CatalogRow> = [];
const shownRows = new WeakMap<
  ReadonlyArray<ListRow>,
  { hidden: ReadonlySet<StringId>; rows: ReadonlyArray<ListRow> }
>();

export function tabRows(
  file: SearchFile,
  catalog: ItemCatalogFile | undefined,
  loot: LootFile | undefined,
  strings: StringsFile | undefined,
  filters: BrowseFilters,
  source: ItemSource,
  language: string | undefined,
): ReadonlyArray<ListRow> {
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
