/*
This oracle owns the Items tab's list, checked on what `tabRows`, `rowNames` and `chooseLabel` give
for a fixture search file, item catalogue and loot file. It owns the filters of
`src/items/browse.ts` and `src/items/catalog-browse.ts`, the list of `src/items/row-names.ts` and
the row names of `src/items/row-label.ts`.

  tabRows(file, catalog, loot, strings, { category: "steelsword" }) // → "Blunt axe", a junk map row whose catalogue also defines it as a steel sword
  tabRows(…, { levelFrom: 20, levelTo: 10 })                        // → no rows
  rowNames(file, catalog, loot, strings).of(id).distinction         // → the first of expansion, category, quality, set, level, region that tells same-name rows apart, else "variant n"
  chooseLabel(kind, text, …)                                       // → unique and non-empty over the whole list
  rowNames(…).of(id).names                                           // → the row and every same-name row nothing tells apart, whose views are its view

Why does "Blunt axe" vanish under Category "Steel sword"? The search file holds one row per name
with the first definition's facts, a junk item; the catalogue's second definition of the same name
is a steel sword. A filter that reads the row alone loses every other definition, though the tab
promises one row per name, matching when any of its definitions matches.

Three parts make the behaviour necessary. The fold: one row per name string, a search row
(the map row) when the name has a place, else a catalogue row folded from every definition. The
ladder: rows of one text and kind are told apart by the first fact on the ladder (expansion,
category, quality, set, level, region of places) that splits them, step by step, else numbered
variants. The view: what the item view shows of a name (its places, its catalogue facts, its loot
lines); two rows of one text whose views are equal are one row that stands for both.

The laws. For every history: a row's Category and Expansion match any definition of its name
(docs/ui.md 6.25 "The Category and Expansion filters match a name when any of its definitions
matches"; decision by the owner, 2026-12-12, for map rows too). Level overlaps, and a From above
To lists nothing (decision by the owner, 2026-12-12, D11). Text, Quality and Source match as 6.25
says. The list is in the Sort's order. A narrower filter keeps a subsequence. No name is listed
twice. Each row's distinction is the ladder's, and rows nothing tells apart are one row (decision
by the owner, 2026-12-12). Control names are unique, non-empty and do not change with the filters.
A row that stands for several names opens a view equal to each of theirs.

How the oracle knows. The model in `item-world.ts` reads only the history: its own fold of the
definitions, its own filter rules, its own ladder and view key. The driver decodes the fixture and
calls production; it records ids, distinctions and labels. Histories hold one to seven names over
four texts, so same-text rows are common, with up to three definitions each, places in two
regions and wolf drop tables with distinct internal IDs; generated histories also repeat map and catalogue names as twins.

Limits. Texts are ASCII words: the journal's word rule for other scripts is the search oracle's.
The views compared are the search file's places, the catalogue entry and the loot lines; the save
badges are not part of a view. One locale (English) names the rows.
*/
import { oracleProperty, differs, pass } from "@tanstack/oracles";
import i18next from "i18next";
import { NO_FILTERS, type BrowseFilters } from "../../src/items/browse.ts";
import { catalogEntry } from "../../src/items/catalog-browse.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import { lootWays } from "../../src/items/loot-ways.ts";
import { chooseLabel, distinctionLine, localizedNames } from "../../src/items/row-label.ts";
import { rowId, rowNames, tabRows } from "../../src/items/row-names.ts";
import { findSources } from "../../src/items/sources.ts";
import type { AtlasEntry, StringId } from "../../src/data/schema.ts";
import {
  BASE_DEF,
  CATS,
  EXPANSIONS,
  FILTER_TEXTS,
  NO_FILTER,
  SETS,
  type Def,
  type Filters,
  type World,
  fixture,
  levelMatches,
  matches,
  modelCompare,
  modelNames,
  modelRows,
  withTwin,
  worldArb,
} from "./item-world.ts";

await i18nReady;
await i18next.changeLanguage("en");

const AUTHORITY = "docs/ui.md 6.25; decision by the owner (GitHub anton-lunev), 2026-12-12";
const REGIONS: AtlasEntry["regions"] = [];
const SOURCES = ["all", "map", "none"] as const;

const browseFilters = (f: Filters): BrowseFilters => {
  const set = SETS[f.quality - 5];
  return {
    ...NO_FILTERS,
    text: FILTER_TEXTS[f.text] ?? "",
    category:
      f.category < 0 ? "all" : CATS[f.category] === "usable" ? "misc" : (CATS[f.category] ?? "all"),
    expansion: f.expansion < 0 ? "all" : (EXPANSIONS[f.expansion] ?? "all"),
    quality:
      f.quality === 0
        ? "any"
        : f.quality <= 5
          ? (String(f.quality) as BrowseFilters["quality"])
          : (set ?? "any"),
    ...(f.from === 0 ? {} : { levelFrom: f.from }),
    ...(f.to === 0 ? {} : { levelTo: f.to }),
    sort: f.byName ? "name" : "level",
  };
};

// Every listed name in the list's order, each row followed by the names it stands for.
function listed(world: World, f: Filters): ReadonlyArray<string> {
  const { search, catalog, loot, strings } = fixture(world);
  const names = rowNames(search, catalog, loot, strings);
  return tabRows(
    search,
    catalog,
    loot,
    strings,
    browseFilters(f),
    SOURCES[f.source] ?? "all",
    "en",
  ).flatMap((row) => names.of(rowId(row)).names);
}

const only = (f: Filters, keys: ReadonlyArray<keyof Filters>): Filters => ({
  ...NO_FILTER,
  ...Object.fromEntries(keys.map((key) => [key, f[key]])),
});

const expectedIds = (world: World, f: Filters) =>
  modelRows(world)
    .filter((row) => matches(row, f))
    .map((row) => row.id)
    .toSorted();

const name = (over: Partial<World["names"][number]> = {}): World["names"][number] => ({
  text: 0,
  placed: false,
  row: BASE_DEF,
  places: [0],
  defs: [],
  ...over,
});
const d = (over: Partial<Def> = {}): Def => ({ ...BASE_DEF, ...over });

oracleProperty({
  id: "items-any-definition",
  owns: ["src/items/browse.ts#browseRows", "src/items/catalog-browse.ts#catalogRows"],
  law: {
    statement:
      "For every name and Category or Expansion choice, the name is listed when any definition of it, its search row's or a catalogue one, is of that category or expansion.",
    authority: AUTHORITY,
    limits: "Four categories, one of them listed under misc; three expansions.",
  },
  histories: {
    arbitrary: worldArb,
    runs: 60,
    fixedSeeds: [601],
    states: ["map row, other definition chosen"],
    constructed: [
      {
        name: "blunt axe as a steel sword",
        enters: ["map row, other definition chosen"],
        build: (w): World => ({
          ...w,
          names: [
            name({
              placed: true,
              row: d({ category: 1 }),
              defs: [d({ category: 1 }), d({ category: 0, expansion: 2 })],
            }),
          ],
          filters: { ...w.filters, category: 0, expansion: 2 },
        }),
      },
    ],
  },
  reached: (w) =>
    modelRows(w).some(
      (row) =>
        row.tag === "map" &&
        matches(row, only(w.filters, ["category", "expansion"])) &&
        row.categories.length > 1,
    ) &&
    (w.filters.category >= 0 || w.filters.expansion >= 0)
      ? ["map row, other definition chosen"]
      : [],
  model: (w) => expectedIds(w, only(w.filters, ["category", "expansion"])),
  driver: (w, observe) =>
    observe("listed", listed(w, only(w.filters, ["category", "expansion"])).toSorted()),
  check: (_, trace, expected) =>
    differs(
      "listed",
      "items-any-definition",
      trace.find((o) => o.checkpoint === "listed")?.value,
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "a row read alone",
      law: "items-any-definition",
      history: { constructed: "blunt axe as a steel sword" },
      corrupt: () => [{ checkpoint: "listed", value: [] }],
    },
  ],
});

oracleProperty({
  id: "items-level-range",
  owns: ["src/items/browse.ts#matchesLevel", "src/items/catalog-browse.ts#catalogRows"],
  law: {
    statement:
      "For every From and To level, a row with a level is listed when its range overlaps them; a From above To lists nothing; a row with no level is listed only while both are empty.",
    authority: AUTHORITY,
    limits: "Levels 1 to 12 with ranges of up to 3.",
  },
  histories: {
    arbitrary: worldArb,
    runs: 60,
    fixedSeeds: [602],
    states: ["inverted range over a listed level"],
    measured: ["overlap"],
    constructed: [
      {
        name: "from 2 to 1 over level 1-2",
        enters: ["inverted range over a listed level"],
        build: (w): World => ({
          ...w,
          names: [
            name({ placed: true, row: d({ level: 1, span: 1 }) }),
            name({ defs: [d({ level: 2 })] }),
          ],
          filters: { ...w.filters, from: 2, to: 1 },
        }),
      },
    ],
  },
  reached: (w) => {
    const f = w.filters;
    if (f.from !== 0 && f.to !== 0 && f.from > f.to)
      return modelRows(w).some((row) => levelMatches(row, { ...f, from: f.to, to: f.from }))
        ? ["inverted range over a listed level"]
        : [];
    return modelRows(w).some((row) => row.level !== undefined && levelMatches(row, f)) &&
      f.from + f.to > 0
      ? ["overlap"]
      : [];
  },
  model: (w) => expectedIds(w, only(w.filters, ["from", "to"])),
  driver: (w, observe) => observe("listed", listed(w, only(w.filters, ["from", "to"])).toSorted()),
  check: (_, trace, expected) =>
    differs(
      "listed",
      "items-level-range",
      trace.find((o) => o.checkpoint === "listed")?.value,
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "an inverted range read as swapped",
      law: "items-level-range",
      history: { constructed: "from 2 to 1 over level 1-2" },
      corrupt: () => [{ checkpoint: "listed", value: ["100", "101"] }],
    },
  ],
});

oracleProperty({
  id: "items-text-quality-source",
  owns: [
    "src/items/browse.ts#filterNames",
    "src/items/browse.ts#matchesQuality",
    "src/items/catalog-browse.ts#listRows",
  ],
  law: {
    statement:
      "For every filter text, Quality and Source, a row is listed when each word of the text begins a word of its name, its quality (common when it has none) or set is the one chosen, and Source keeps its kind.",
    authority: "docs/ui.md 6.25, Tools",
    limits: "ASCII names and filter words; two set tags.",
  },
  histories: {
    arbitrary: worldArb,
    runs: 60,
    fixedSeeds: [603],
    states: ["set chosen", "text narrows"],
    constructed: [
      {
        name: "griffin set",
        enters: ["set chosen"],
        build: (w): World => ({
          ...w,
          names: [
            name({ placed: true, row: d({ set: 1 }) }),
            name({ defs: [d({ set: 1, quality: 4 })] }),
            name({ defs: [d()] }),
          ],
          filters: { ...w.filters, quality: 6 },
        }),
      },
      {
        name: "old l",
        enters: ["text narrows"],
        build: (w): World => ({
          ...w,
          names: [name({ text: 1, placed: true }), name({ text: 2, defs: [d()] })],
          filters: { ...w.filters, text: 3 },
        }),
      },
    ],
  },
  reached: (w) => [
    ...(w.filters.quality >= 6 && modelRows(w).some((row) => row.set === w.filters.quality - 5)
      ? ["set chosen"]
      : []),
    ...(w.filters.text !== 0 && modelRows(w).some((row) => !matches(row, only(w.filters, ["text"])))
      ? ["text narrows"]
      : []),
  ],
  model: (w) => expectedIds(w, only(w.filters, ["text", "quality", "source"])),
  driver: (w, observe) =>
    observe("listed", listed(w, only(w.filters, ["text", "quality", "source"])).toSorted()),
  check: (_, trace, expected) =>
    differs(
      "listed",
      "items-text-quality-source",
      trace.find((o) => o.checkpoint === "listed")?.value,
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "a set read as a quality",
      law: "items-text-quality-source",
      history: { constructed: "griffin set" },
      corrupt: () => [{ checkpoint: "listed", value: ["100"] }],
    },
  ],
});

// Sort only the visible representatives. Expanding interleaved twins before sorting would
// impose an order on IDs that are not separate rows in the tab.
function expectedRows(w: World) {
  const names = modelNames(w);
  return modelRows(w).filter((row) => matches(row, w.filters) && !names.get(row.id)?.hidden);
}

oracleProperty({
  id: "items-order",
  owns: ["src/items/browse.ts#browseRows", "src/items/catalog-browse.ts#listRows"],
  law: {
    statement:
      "For every list, rows are by level, rows with no level last, then by name in the language's order; By name sorts by name alone; equal rows keep map rows first, each in the file's order.",
    authority: "docs/ui.md 6.25, Sort",
    limits: "English collation only.",
  },
  histories: {
    arbitrary: worldArb,
    runs: 60,
    fixedSeeds: [604],
    states: ["level tie", "by name"],
    constructed: [
      {
        name: "name before level",
        enters: ["by name"],
        build: (w): World => ({
          ...w,
          names: [name({ text: 2, placed: true, row: d({ level: 1 }) }), name({ defs: [d()] })],
          filters: { ...NO_FILTER, byName: true },
        }),
      },
      {
        name: "two of level 3",
        enters: ["level tie"],
        build: (w): World => ({
          ...w,
          names: [
            name({ text: 2, placed: true, row: d({ level: 3 }) }),
            name({ text: 0, defs: [d({ level: 3 })] }),
            name({ defs: [d()] }),
          ],
          filters: { ...NO_FILTER },
        }),
      },
    ],
  },
  reached: (w) => {
    const levels = expectedRows(w).flatMap((row) => (row.level === undefined ? [] : [row.level]));
    if (w.filters.byName && expectedRows(w).length > 1) return ["by name"];
    return new Set(levels).size < levels.length ? ["level tie"] : [];
  },
  model: (w) =>
    expectedRows(w)
      .toSorted(modelCompare(w.filters.byName))
      .map((row) => row.id),
  driver: (w, observe) => {
    const { search, catalog, loot, strings } = fixture(w);
    observe(
      "order",
      tabRows(
        search,
        catalog,
        loot,
        strings,
        browseFilters(w.filters),
        SOURCES[w.filters.source] ?? "all",
        "en",
      ).map(rowId),
    );
  },
  check: (_, trace, expected) =>
    differs("order", "items-order", trace.find((o) => o.checkpoint === "order")?.value, expected) ??
    pass,
  calibrations: [
    {
      name: "reversed",
      law: "items-order",
      history: { constructed: "two of level 3" },
      corrupt: (trace) =>
        trace.map((o) => ({ ...o, value: [...(o.value as Array<string>)].reverse() })),
    },
  ],
});

const FILTER_KEYS: ReadonlyArray<keyof Filters> = [
  "text",
  "category",
  "expansion",
  "quality",
  "from",
  "to",
  "source",
];

oracleProperty({
  id: "items-narrow",
  owns: ["src/items/row-names.ts#tabRows"],
  law: {
    statement:
      "For every filter set and each filter in it, dropping that filter lists a superset in which the narrower list appears in the same order.",
    authority: "docs/ui.md 6.25 (the list is the filters' conjunction, in the Sort's order)",
    limits: "One filter dropped at a time.",
  },
  histories: {
    arbitrary: worldArb,
    runs: 40,
    fixedSeeds: [605],
    states: ["two filters"],
    constructed: [
      {
        name: "category and text",
        enters: ["two filters"],
        build: (w): World => ({ ...w, filters: { ...w.filters, category: 1, text: 1 } }),
      },
    ],
  },
  reached: (w) =>
    FILTER_KEYS.filter((key) => w.filters[key] !== NO_FILTER[key]).length >= 2
      ? ["two filters"]
      : [],
  model: (w) => FILTER_KEYS.filter((key) => w.filters[key] !== NO_FILTER[key]).map(() => true),
  driver: (w, observe) => {
    const narrow = listed(w, w.filters);
    observe(
      "kept",
      FILTER_KEYS.filter((key) => w.filters[key] !== NO_FILTER[key]).map((key) => {
        const wide = listed(w, { ...w.filters, [key]: NO_FILTER[key] });
        return wide.filter((id) => narrow.includes(id)).join() === narrow.join();
      }),
    );
  },
  check: (_, trace, expected) =>
    differs("kept", "items-narrow", trace.find((o) => o.checkpoint === "kept")?.value, expected) ??
    pass,
  calibrations: [
    {
      name: "a wider list loses a row",
      law: "items-narrow",
      history: { constructed: "category and text" },
      corrupt: (trace) =>
        trace.map((o) => ({ ...o, value: (o.value as Array<boolean>).map(() => false) })),
    },
  ],
});

oracleProperty({
  id: "items-one-row-per-name",
  owns: ["src/items/catalog-browse.ts#addedEntries", "src/items/row-names.ts#tabRows"],
  law: {
    statement:
      "For every list, each name string is listed once: a name with a place has its map row only, and a name every definition of which is a quest's item and that has no place is not listed.",
    authority: "docs/ui.md 6.25, The items",
    limits: "Up to three definitions per name.",
  },
  histories: {
    arbitrary: worldArb,
    runs: 60,
    fixedSeeds: [606],
    states: ["map row with definitions", "quest-only name"],
    constructed: [
      {
        name: "placed and defined",
        enters: ["map row with definitions"],
        build: (w): World => ({
          ...w,
          names: [name({ placed: true, defs: [d(), d({ category: 2 })] })],
          filters: NO_FILTER,
        }),
      },
      {
        name: "quest items only",
        enters: ["quest-only name"],
        build: (w): World => ({
          ...w,
          names: [name({ defs: [d({ quest: true })] }), name({ defs: [d()] })],
          filters: NO_FILTER,
        }),
      },
    ],
  },
  reached: (w) => [
    ...(w.names.some((n) => n.placed && n.defs.length > 0) ? ["map row with definitions"] : []),
    ...(w.names.some((n) => !n.placed && n.defs.length > 0 && n.defs.every((x) => x.quest))
      ? ["quest-only name"]
      : []),
  ],
  model: (w) =>
    modelRows(w)
      .map((row) => `${row.tag} ${row.id}`)
      .toSorted(),
  driver: (w, observe) => {
    const { search, catalog, loot, strings } = fixture(w);
    const names = rowNames(search, catalog, loot, strings);
    observe(
      "rows",
      tabRows(search, catalog, loot, strings, NO_FILTERS, "all", "en")
        .flatMap((row) => names.of(rowId(row)).names.map((id) => `${row._tag} ${id}`))
        .toSorted(),
    );
  },
  check: (_, trace, expected) =>
    differs(
      "rows",
      "items-one-row-per-name",
      trace.find((o) => o.checkpoint === "rows")?.value,
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "a placed name listed twice",
      law: "items-one-row-per-name",
      history: { constructed: "placed and defined" },
      corrupt: () => [{ checkpoint: "rows", value: ["catalog 100", "map 100"] }],
    },
  ],
});

// Same-name worlds the generator reaches rarely: three rows of one text.
const twins = (w: World, over: ReadonlyArray<Partial<World["names"][number]>>): World => ({
  ...w,
  names: over.map((o) => name(o)),
  filters: NO_FILTER,
  loot: true,
});

const sameText = (w: World) => {
  const rows = modelRows(w);
  return rows.some((a) => rows.some((b) => a !== b && a.tag === b.tag && a.text === b.text));
};

oracleProperty({
  id: "items-distinction",
  owns: ["src/items/row-names.ts#rowNames"],
  law: {
    statement:
      "For every set of rows of one text and kind, each row is told apart by the first of expansion, category, quality, set, level and its places' regions that splits them, step by step; rows still tied are numbered variants when their item views differ, and are one row standing for them all when they do not.",
    authority: AUTHORITY,
    limits:
      "Views compare places, catalogue entries and loot lines; without the loot file no row stands for another.",
  },
  histories: {
    arbitrary: worldArb,
    runs: 80,
    fixedSeeds: [607],
    states: ["split by expansion", "variants", "one row for two", "split by region"],
    constructed: [
      {
        name: "two regions and a shared endpoint",
        enters: ["split by region"],
        build: (w): World =>
          twins(w, [
            { placed: true, places: [0], row: d({ level: 3 }) },
            { placed: true, places: [2], row: d({ level: 3 }) },
            { placed: true, places: [0], row: d({ level: 3, span: 1 }) },
          ]),
      },
      {
        name: "chest key",
        enters: ["split by expansion"],
        build: (w): World =>
          twins(w, [
            { placed: true, row: d({ expansion: 1 }) },
            { placed: true, row: d({ category: 3 }) },
          ]),
      },
      {
        name: "skellige breeches",
        enters: ["variants"],
        build: (w): World =>
          twins(w, [
            { placed: true, row: d({ icon: 0 }) },
            { placed: true, row: d({ icon: 1 }) },
          ]),
      },
      {
        name: "fist fights",
        enters: ["one row for two"],
        build: (w): World =>
          twins(w, [
            { defs: [d({ category: 3 })] },
            { defs: [d({ category: 3 })] },
            { defs: [d({ category: 3, drops: true })] },
          ]),
      },
    ],
  },
  reached: (w) => {
    const names = [...modelNames(w).values()];
    return [
      ...(names.some((n) => n.distinction[0]?._tag === "expansion") ? ["split by expansion"] : []),
      ...(names.some((n) => n.distinction.some((x) => x._tag === "variant")) ? ["variants"] : []),
      ...(names.some((n) => n.names.length > 1) ? ["one row for two"] : []),
      ...(names.some((n) => n.distinction.some((x) => x._tag === "region"))
        ? ["split by region"]
        : []),
    ];
  },
  model: (w) =>
    Object.fromEntries(
      [...modelNames(w)].flatMap(([id, n]) =>
        n.hidden ? [] : [[id, { distinction: n.distinction, names: n.names }]],
      ),
    ),
  driver: (w, observe) => {
    const { search, catalog, loot, strings } = fixture(w);
    const reversed = { ...search, items: search.items.toReversed() };
    const reversedCatalog = {
      ...catalog,
      items: catalog.items.toSorted((a, b) => Number(b.nameStringId) - Number(a.nameStringId)),
    };
    const names = rowNames(reversed, reversedCatalog, loot, strings);
    observe(
      "names",
      Object.fromEntries(
        tabRows(reversed, reversedCatalog, loot, strings, NO_FILTERS, "all", "en").map((row) => {
          const { distinction, names: of } = names.of(rowId(row));
          return [rowId(row), { distinction, names: of }];
        }),
      ),
    );
  },
  check: (_, trace, expected) =>
    differs(
      "names",
      "items-distinction",
      trace.find((o) => o.checkpoint === "names")?.value,
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "breeches without their variant",
      law: "items-distinction",
      history: { constructed: "skellige breeches" },
      corrupt: () => [
        {
          checkpoint: "names",
          value: {
            "100": { distinction: [], names: ["100"] },
            "101": { distinction: [], names: ["101"] },
          },
        },
      ],
    },
  ],
});

function labels(w: World, f: Filters) {
  const { search, catalog, loot, strings } = fixture(w);
  const words = { t: i18next.t, language: "en", file: search, strings, regions: REGIONS };
  const names = localizedNames(rowNames(search, catalog, loot, strings), words);
  return tabRows(
    search,
    catalog,
    loot,
    strings,
    browseFilters(f),
    SOURCES[f.source] ?? "all",
    "en",
  ).map((row) => {
    const id = rowId(row);
    const name = names.of(id);
    const text = row.row.name;
    const label = chooseLabel(row._tag, text, name, words);
    const set = row._tag === "map" ? chooseLabel("set", text, name, words) : undefined;
    const line = distinctionLine(name.distinction, words);
    const full = distinctionLine(name.distinction, words, true);
    return { id, text, label, set, line, full, kind: row._tag };
  });
}

oracleProperty({
  id: "items-unique-names",
  owns: [
    "src/items/row-label.ts#chooseLabel",
    "src/items/row-label.ts#distinctionLine",
    "src/items/row-label.ts#localizedNames",
  ],
  law: {
    statement:
      "For every list, each control names its action, item and visible distinction, no two rows share one, and a row's name under any filters is its name in the whole list.",
    authority: AUTHORITY + "; docs/ui.md 6.25 Agent names",
    limits: "English names; regions are named by their ID in the fixture.",
  },
  histories: {
    arbitrary: worldArb,
    runs: 60,
    fixedSeeds: [608],
    states: ["same text"],
    constructed: [
      {
        name: "an item named like a distinguished row",
        enters: ["same text"],
        build: (w): World =>
          twins(w, [
            { placed: true },
            { placed: true, row: d({ expansion: 1 }) },
            { placed: true, text: 3 },
          ]),
      },
      {
        name: "level and expansion in both labels",
        enters: ["same text"],
        build: (w): World =>
          twins(w, [
            { placed: true, row: d({ level: 1, expansion: 1 }) },
            { placed: true, row: d({ level: 2, expansion: 1 }) },
            { placed: true, row: d({ level: 1, expansion: 2 }) },
          ]),
      },
      {
        name: "two breeches",
        enters: ["same text"],
        build: (w): World =>
          twins(w, [
            { placed: true, row: d({ icon: 0 }) },
            { placed: true, row: d({ icon: 1 }) },
          ]),
      },
    ],
  },
  reached: (w) => (sameText(w) ? ["same text"] : []),
  model: () => ({ empty: 0, repeated: 0, changed: 0, mismatched: 0 }),
  driver: (w, observe) => {
    const whole = labels(w, NO_FILTER);
    const texts = whole.flatMap(({ label, set }) => (set === undefined ? [label] : [label, set]));
    const byId = new Map(whole.map(({ id, label }) => [id, label]));
    observe("names", {
      empty: texts.filter((label) => label.trim() === "").length,
      repeated: texts.length - new Set(texts).size,
      changed: labels(w, w.filters).filter(({ id, label }) => byId.get(id) !== label).length,
      mismatched: whole.filter(({ text, label, set, line, full, kind }) => {
        const title = full === "" ? text : text + " (" + full.replaceAll(" · ", ", ") + ")";
        const action = kind === "map" ? "Show locations for " : "Select catalog item ";
        return (
          label !== action + title ||
          (kind === "map" && set !== "Isolate mapped item " + title) ||
          line !==
            full
              .split(" · ")
              .filter((part) => !part.startsWith("Level "))
              .join(" · ")
        );
      }).length,
    });
  },
  check: (_, trace, expected) =>
    differs(
      "names",
      "items-unique-names",
      trace.find((o) => o.checkpoint === "names")?.value,
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "two buttons of one name",
      law: "items-unique-names",
      history: { constructed: "two breeches" },
      corrupt: () => [
        { checkpoint: "names", value: { empty: 0, repeated: 1, changed: 0, mismatched: 0 } },
      ],
    },
  ],
});

// What the item view shows of a name, by production's own readers, less the name itself.
function viewOf(w: World, id: StringId): string {
  const { search, catalog, loot } = fixture(w);
  const found = findSources(search, id);
  const { nameStringId: _entry, ...entry } = catalogEntry(catalog, id) ?? { nameStringId: id };
  const drops = loot === undefined ? undefined : lootWays(loot, id, catalog).creatures;
  return JSON.stringify({
    places: found?.sources.map(({ at, how }) => [how, at]).toSorted(),
    icon: found?.icon,
    quality: found?.quality,
    entry,
    drops: drops?.map(({ name, rolls, odds }) => [name, rolls, odds]),
  });
}

oracleProperty({
  id: "items-one-row-for-twins",
  owns: ["src/items/row-names.ts#rowNames", "src/items/row-names.ts#tabRows"],
  law: {
    statement:
      "For every row that stands for several names, the item view of each of them equals the view of the row's own name, which the row opens.",
    authority: AUTHORITY + " (a row that stands for two opens both)",
    limits: "The view is compared through findSources, catalogEntry and lootWays.",
  },
  histories: {
    arbitrary: worldArb,
    runs: 60,
    fixedSeeds: [609],
    states: ["one row for two"],
    constructed: [
      {
        name: "the same places and wolf drops in separate tables",
        enters: ["one row for two"],
        build: (w): World =>
          twins(w, [
            { placed: true, places: [0, 1], defs: [d({ drops: true })] },
            { placed: true, places: [1, 0], defs: [d({ drops: true })] },
          ]),
      },
      {
        name: "generated twins",
        enters: ["one row for two"],
        build: withTwin,
      },
      {
        name: "map fragments",
        enters: ["one row for two"],
        build: (w): World =>
          twins(w, [{ defs: [d({ category: 2 })] }, { defs: [d({ category: 2 })] }]),
      },
    ],
  },
  reached: (w) =>
    [...modelNames(w).values()].some((n) => n.names.length > 1) ? ["one row for two"] : [],
  model: (w) =>
    Object.fromEntries(
      [...modelNames(w)].flatMap(([id, n]) => (n.hidden ? [] : [[id, n.names.length]])),
    ),
  driver: (w, observe) => {
    const { search, catalog, loot, strings } = fixture(w);
    const names = rowNames(search, catalog, loot, strings);
    const rows = tabRows(search, catalog, loot, strings, NO_FILTERS, "all", "en");
    observe(
      "views",
      Object.fromEntries(
        rows.map((row) => {
          const of = names.of(rowId(row)).names;
          const own = viewOf(w, rowId(row));
          return [
            rowId(row),
            of[0] === rowId(row) && of.every((other) => viewOf(w, other) === own) ? of.length : -1,
          ];
        }),
      ),
    );
  },
  check: (_, trace, expected) =>
    differs(
      "views",
      "items-one-row-for-twins",
      trace.find((o) => o.checkpoint === "views")?.value,
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "a row standing for a different item",
      law: "items-one-row-for-twins",
      history: { constructed: "map fragments" },
      corrupt: () => [{ checkpoint: "views", value: { "100": -1 } }],
    },
  ],
});
