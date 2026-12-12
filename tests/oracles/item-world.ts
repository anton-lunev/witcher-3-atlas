// The fixture world of the item oracles, its histories and its model. Test-free, so both oracle
// files share it; nothing here reads production except the schemas that decode the fixture.
import { Schema } from "effect";
import fc from "fast-check";
import {
  ItemCatalogFile,
  LootFile,
  SearchFile,
  StringsFile,
  type Expansion,
  type ItemSetTag,
} from "../../src/data/schema.ts";

// Categories: three of the tab's own and one ("usable") it lists under "misc".
export const CATS = ["steelsword", "junk", "book", "usable"] as const;
export const EXPANSIONS: ReadonlyArray<Expansion> = ["base", "hearts-of-stone", "blood-and-wine"];
export const SETS: ReadonlyArray<ItemSetTag | undefined> = [undefined, "GryphonSet", "BearSet"];
// Texts shared on purpose: two names often read the same.
export const TEXTS = ["Axe", "Old letter", "Letter"] as const;
export const FILTER_TEXTS = ["", "a", "let", "old l", "x"] as const;
export const ICONS = [
  "data/items/axe.0000000000000001.webp",
  "data/items/scroll.0000000000000002.webp",
] as const;
// Spots 0 and 1 are in region 0, spot 2 in region 1.
export const SPOT_REGIONS = [0, 0, 1] as const;

export interface Def {
  readonly category: number;
  readonly expansion: number;
  // 0: none, else 1 to 5.
  readonly quality: number;
  // 0: none, else the required level.
  readonly level: number;
  // levelMax is level + span when both are above 0.
  readonly span: number;
  readonly set: number;
  readonly quest: boolean;
  readonly icon: number;
  // The definition is in the wolf's drop table.
  readonly drops: boolean;
}

export interface NameH {
  readonly text: number;
  // A search row (a place on the map) for the name, with its own facts.
  readonly placed: boolean;
  readonly row: Def;
  readonly places: ReadonlyArray<number>;
  // The catalogue's definitions of the name.
  readonly defs: ReadonlyArray<Def>;
}

export interface Filters {
  readonly text: number;
  // -1: all.
  readonly category: number;
  readonly expansion: number;
  // 0: any, 1 to 5 a quality, 6 and 7 the sets.
  readonly quality: number;
  // 0: empty.
  readonly from: number;
  readonly to: number;
  readonly byName: boolean;
  // 0 all, 1 map, 2 none.
  readonly source: number;
}

export interface World {
  readonly names: ReadonlyArray<NameH>;
  readonly filters: Filters;
  // The loot file has loaded.
  readonly loot: boolean;
}

const def = fc.record({
  category: fc.integer({ min: 0, max: CATS.length - 1 }),
  expansion: fc.integer({ min: 0, max: 2 }),
  quality: fc.integer({ min: 0, max: 5 }),
  level: fc.integer({ min: 0, max: 12 }),
  span: fc.integer({ min: 0, max: 3 }),
  set: fc.integer({ min: 0, max: 2 }),
  quest: fc.boolean(),
  icon: fc.integer({ min: 0, max: 1 }),
  drops: fc.boolean(),
});

export const filtersArb = fc.record({
  text: fc.integer({ min: 0, max: FILTER_TEXTS.length - 1 }),
  category: fc.integer({ min: -1, max: CATS.length - 1 }),
  expansion: fc.integer({ min: -1, max: 2 }),
  quality: fc.integer({ min: 0, max: 7 }),
  from: fc.integer({ min: 0, max: 12 }),
  to: fc.integer({ min: 0, max: 12 }),
  byName: fc.boolean(),
  source: fc.integer({ min: 0, max: 2 }),
});

export const worldArb: fc.Arbitrary<World> = fc.record({
  names: fc.array(
    fc.record({
      text: fc.integer({ min: 0, max: TEXTS.length - 1 }),
      placed: fc.boolean(),
      row: def,
      places: fc.uniqueArray(fc.integer({ min: 0, max: 2 }), { minLength: 1, maxLength: 3 }),
      defs: fc.array(def, { maxLength: 3 }),
    }),
    { minLength: 1, maxLength: 7 },
  ),
  filters: filtersArb,
  loot: fc.boolean(),
});

export const NO_FILTER: Filters = {
  text: 0,
  category: -1,
  expansion: -1,
  quality: 0,
  from: 0,
  to: 0,
  byName: false,
  source: 0,
};

export const BASE_DEF: Def = {
  category: 0,
  expansion: 0,
  quality: 0,
  level: 0,
  span: 0,
  set: 0,
  quest: false,
  icon: 0,
  drops: false,
};

export const idOf = (index: number): string => String(100 + index);
export const defId = (name: number, index: number): string => `n${name}d${index}`;

// ---- The fixture: what production reads.

const expansionOf = (index: number): Expansion | undefined =>
  index === 0 ? undefined : EXPANSIONS[index];
const facts = (d: Def) => ({
  category: CATS[d.category] ?? "junk",
  ...(d.quality === 0 ? {} : { quality: d.quality }),
  ...(d.level === 0 ? {} : { level: d.level }),
  ...(d.level === 0 || d.span === 0 ? {} : { levelMax: d.level + d.span }),
  ...(SETS[d.set] === undefined ? {} : { setTag: SETS[d.set] }),
  ...(expansionOf(d.expansion) === undefined ? {} : { expansion: expansionOf(d.expansion) }),
  icon: ICONS[d.icon],
});

export function fixture(world: World) {
  const search = Schema.decodeUnknownSync(SearchFile)({
    regions: ["velen", "skellige"],
    kinds: [],
    spots: SPOT_REGIONS.map((region, index) => ({
      _tag: "Container",
      region,
      sel: `${region === 0 ? "velen" : "skellige"}/Container/c${index}`,
      kind: "chest",
      x: index,
      y: index,
    })),
    quests: [],
    items: world.names.flatMap((name, index) =>
      name.placed
        ? [
            {
              nameStringId: idOf(index),
              ...facts(name.row),
              sold: [],
              found: name.places,
              picked: [],
            },
          ]
        : [],
    ),
    cards: [],
    random: [],
  });
  const catalog = Schema.decodeUnknownSync(ItemCatalogFile)({
    items: world.names.flatMap((name, index) =>
      name.defs.map((d, at) => ({
        id: defId(index, at),
        nameStringId: idOf(index),
        ...facts(d),
        ...(d.quest ? { quest: true } : {}),
      })),
    ),
    quests: [],
  });
  const dropped = world.names.flatMap((name, index) =>
    name.defs.flatMap((d, at) => (d.drops ? [{ name: index, at }] : [])),
  );
  const loot = Schema.decodeUnknownSync(LootFile)({
    files: [{ bundle: "b", depotPath: "fixture.xml", contentHash: "0000000000000000" }],
    items: dropped.map(({ name, at }) => ({
      id: defId(name, at),
      nameStringId: idOf(name),
      category: "junk",
      quest: false,
    })),
    tables: [
      {
        id: "wolf",
        rolls: { min: 1, max: 1 },
        source: 0,
        giver: { _tag: "Creature", name: "Wolf" },
        entries: dropped.map(({ name, at }) => ({
          item: defId(name, at),
          quantity: { min: 1, max: 1 },
          odds: { _tag: "Guaranteed" },
        })),
      },
    ],
    quests: [],
  });
  const strings = Schema.decodeUnknownSync(StringsFile)({
    locale: "en",
    strings: Object.fromEntries(world.names.map((name, index) => [idOf(index), TEXTS[name.text]])),
  });
  return { search, catalog, loot: world.loot ? loot : undefined, strings };
}

// ---- The model: the tab as docs/ui.md section 6.25 describes it, from the history alone.

export interface ModelRow {
  readonly tag: "map" | "catalog";
  readonly index: number;
  readonly id: string;
  readonly text: string;
  // What the row itself says: the search row's facts, or the folded definitions'.
  readonly category: string;
  readonly expansion: number;
  readonly quality: number;
  readonly set: number;
  readonly level: number | undefined;
  readonly levelMax: number | undefined;
  // Every definition's category and expansion, the row's own included (the any-definition rule).
  readonly categories: ReadonlyArray<string>;
  readonly expansions: ReadonlyArray<number>;
  readonly regions: ReadonlyArray<number> | undefined;
}

// docs/ui.md 6.25 Category: every other category is listed under "misc".
export const tabCategory = (category: string): string =>
  category === "usable" ? "misc" : category;

const first = <A>(values: ReadonlyArray<A | undefined>): A | undefined =>
  values.find((value) => value !== undefined);

export function modelRows(world: World): ReadonlyArray<ModelRow> {
  return world.names.flatMap((name, index): ReadonlyArray<ModelRow> => {
    const text = TEXTS[name.text] ?? "";
    const defCats = name.defs.map((d) => CATS[d.category] ?? "junk");
    const defExps = name.defs.map((d) => d.expansion);
    if (name.placed) {
      const r = name.row;
      return [
        {
          tag: "map",
          index,
          id: idOf(index),
          text,
          category: CATS[r.category] ?? "junk",
          expansion: r.expansion,
          quality: r.quality === 0 ? 1 : r.quality,
          set: r.set,
          level: r.level === 0 ? undefined : r.level,
          levelMax: r.level === 0 || r.span === 0 ? undefined : r.level + r.span,
          categories: [CATS[r.category] ?? "junk", ...defCats],
          expansions: [r.expansion, ...defExps],
          regions: [...new Set(name.places.map((at) => SPOT_REGIONS[at] ?? 0))].toSorted(
            (a, b) => a - b,
          ),
        },
      ];
    }
    // A name every definition of which is a quest's item is left to the journal.
    if (name.defs.length === 0 || name.defs.every((d) => d.quest)) return [];
    const levels = name.defs.flatMap((d) => (d.level === 0 ? [] : [d.level]));
    const highs = name.defs.flatMap((d) =>
      d.level === 0 ? [] : [d.span === 0 ? d.level : d.level + d.span],
    );
    const low = levels.length === 0 ? undefined : Math.min(...levels);
    const high = highs.length === 0 ? undefined : Math.max(...highs);
    const head = name.defs[0] ?? BASE_DEF;
    return [
      {
        tag: "catalog",
        index,
        id: idOf(index),
        text,
        category: CATS[head.category] ?? "junk",
        expansion: head.expansion,
        quality: first(name.defs.map((d) => (d.quality === 0 ? undefined : d.quality))) ?? 1,
        set: first(name.defs.map((d) => (d.set === 0 ? undefined : d.set))) ?? 0,
        level: low,
        levelMax: high === undefined || high === low ? undefined : high,
        categories: defCats,
        expansions: defExps,
        regions: undefined,
      },
    ];
  });
}

const terms = (text: string) => text.toLowerCase().match(/[a-z0-9]+/gu) ?? [];

export function matches(row: ModelRow, f: Filters): boolean {
  if (f.category >= 0) {
    const wanted = tabCategory(CATS[f.category] ?? "");
    if (!row.categories.some((category) => tabCategory(category) === wanted)) return false;
  }
  if (f.expansion >= 0 && !row.expansions.includes(f.expansion)) return false;
  if (f.quality >= 1 && f.quality <= 5 && row.quality !== f.quality) return false;
  if (f.quality >= 6 && row.set !== f.quality - 5) return false;
  if (!levelMatches(row, f)) return false;
  const words = terms(row.text);
  if (!terms(FILTER_TEXTS[f.text] ?? "").every((term) => words.some((w) => w.startsWith(term))))
    return false;
  return f.source === 0 || (f.source === 1) === (row.tag === "map");
}

// docs/ui.md 6.25 Level, with the owner's ruling of 2026-12-12: "From 20, To 10" lists nothing.
export function levelMatches(row: ModelRow, f: Filters): boolean {
  if (f.from === 0 && f.to === 0) return true;
  if (f.from !== 0 && f.to !== 0 && f.from > f.to) return false;
  if (row.level === undefined) return false;
  const high = row.levelMax ?? row.level;
  return (f.from === 0 || high >= f.from) && (f.to === 0 || row.level <= f.to);
}

const collator = new Intl.Collator("en");
// Level (none last), then name; equal rows keep map rows first, each in the file's order.
export function modelCompare(byName: boolean) {
  return (a: ModelRow, b: ModelRow): number => {
    if (!byName && a.level !== b.level) {
      if (a.level === undefined) return 1;
      if (b.level === undefined) return -1;
      return a.level - b.level;
    }
    return (
      collator.compare(a.text, b.text) ||
      (a.tag === b.tag ? a.index - b.index : a.tag === "map" ? -1 : 1)
    );
  };
}

// ---- Same-name rows (owner ruling, 2026-12-12).

export type ModelDistinction =
  | { readonly _tag: "expansion"; readonly expansion: Expansion }
  | { readonly _tag: "category"; readonly category: string }
  | { readonly _tag: "quality"; readonly quality: number }
  | { readonly _tag: "set"; readonly set: ItemSetTag }
  | { readonly _tag: "level"; readonly level: number; readonly levelMax: number | undefined }
  | { readonly _tag: "region"; readonly regions: ReadonlyArray<number> }
  | { readonly _tag: "variant"; readonly number: number };

// The ladder, in its order: each step a row's value, or undefined where the row has none.
const LADDER: ReadonlyArray<(row: ModelRow) => ModelDistinction | undefined> = [
  (row) => ({ _tag: "expansion", expansion: EXPANSIONS[row.expansion] ?? "base" }),
  (row) => ({ _tag: "category", category: tabCategory(row.category) }),
  (row) => ({ _tag: "quality", quality: row.quality }),
  (row) => {
    const set = SETS[row.set];
    return set === undefined ? undefined : { _tag: "set", set };
  },
  (row) =>
    row.level === undefined
      ? undefined
      : { _tag: "level", level: row.level, levelMax: row.levelMax },
  (row) =>
    row.regions === undefined || row.regions.length === 0
      ? undefined
      : { _tag: "region", regions: row.regions },
];

// What the item view shows of a name: everything the player could tell two names apart by.
function viewOf(world: World, row: ModelRow): string {
  const name = world.names[row.index];
  if (name === undefined) return "";
  const defs = name.defs;
  const dropping = defs.filter((d) => d.drops).length;
  const quality = first(defs.map((d) => (d.quality === 0 ? undefined : d.quality)));
  const levels = defs.flatMap((d) => (d.level === 0 ? [] : [d.level]));
  const highs = defs.flatMap((d) =>
    d.level === 0 ? [] : [d.span === 0 ? d.level : d.level + d.span],
  );
  const low = levels.length === 0 ? undefined : Math.min(...levels);
  const high = highs.length === 0 ? undefined : Math.max(...highs);
  return JSON.stringify({
    tag: row.tag,
    placed: name.placed
      ? { icon: name.row.icon, quality: name.row.quality, places: name.places }
      : 0,
    catalog:
      defs.length === 0
        ? 0
        : {
            category: defs[0]?.category,
            categories: [...new Set(defs.map((d) => d.category))],
            quality,
            icon: defs[0]?.icon,
            low,
            high: high === low ? undefined : high,
            set: first(defs.map((d) => (d.set === 0 ? undefined : d.set))),
            expansion: defs[0]?.expansion,
            expansions: [...new Set(defs.map((d) => d.expansion))],
            quest: defs.every((d) => d.quest),
          },
    // One dropping definition reads "always"; two in one table "may drop".
    drops: Math.min(dropping, 2),
  });
}

export interface ModelName {
  readonly distinction: ReadonlyArray<ModelDistinction>;
  readonly names: ReadonlyArray<string>;
  readonly hidden: boolean;
}

const keyOf = (value: ModelDistinction | undefined) => JSON.stringify(value ?? null);

export function modelNames(world: World): ReadonlyMap<string, ModelName> {
  const rows = modelRows(world);
  const result = new Map<string, ModelName>();
  const groups = new Map<string, Array<ModelRow>>();
  for (const row of rows) {
    const key = `${row.tag} ${row.text}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  for (const group of groups.values()) {
    const parts = new Map<string, Array<ModelDistinction>>(group.map((row) => [row.id, []]));
    const settle = (cluster: ReadonlyArray<ModelRow>, step: number) => {
      if (cluster.length === 1) {
        const [row] = cluster;
        if (row !== undefined)
          result.set(row.id, {
            distinction: parts.get(row.id) ?? [],
            names: [row.id],
            hidden: false,
          });
        return;
      }
      const ladder = LADDER[step];
      if (ladder !== undefined) {
        const values = new Map<string, Array<ModelRow>>();
        for (const row of cluster) {
          const key = keyOf(ladder(row));
          values.set(key, [...(values.get(key) ?? []), row]);
        }
        if (values.size > 1)
          for (const row of cluster) {
            const value = ladder(row);
            if (value !== undefined) parts.get(row.id)?.push(value);
          }
        for (const sub of values.values()) settle(sub, step + 1);
        return;
      }
      // Nothing on the ladder tells them apart: one row per view, numbered when the views differ.
      const views = new Map<string, Array<ModelRow>>();
      for (const row of cluster) {
        const view = world.loot ? viewOf(world, row) : row.id;
        views.set(view, [...(views.get(view) ?? []), row]);
      }
      let number = 0;
      for (const same of views.values()) {
        number += 1;
        const ids = same.map((row) => row.id);
        const distinction =
          views.size > 1
            ? [...(parts.get(ids[0] ?? "") ?? []), { _tag: "variant" as const, number }]
            : (parts.get(ids[0] ?? "") ?? []);
        same.forEach((row, at) => result.set(row.id, { distinction, names: ids, hidden: at > 0 }));
      }
    };
    settle(
      group.toSorted((a, b) => a.index - b.index),
      0,
    );
  }
  return result;
}
