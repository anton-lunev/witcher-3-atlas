// No browser import: the unit tests run this module in Node.
import { Schema } from "effect";
import { memoize } from "effect/Function";
import {
  Expansion,
  type ItemCatalogFile,
  ItemSetTag,
  type SearchFile,
  type SearchItem,
  type StringId,
  type StringsFile,
} from "../data/schema.ts";
import { namedItemText } from "../data/names.ts";
import { baseOf } from "../gwent/checklist.ts";
import { fold, tokenize } from "../search/normalize.ts";
import { type ItemSources, type Source, type SourceHow, findSources } from "./sources.ts";
import { AutoLevelChoice, autoLevel, matchesAutoLevel } from "./auto-level.ts";

// docs/ui.md section 6.25: Show on map draws at most this many items' places at once.
export const MAP_ITEMS_MAX = 100;
// docs/ui.md section 6.25: rows are shown a page at a time.
export const ROWS_PER_PAGE = 100;
export const LEVEL_MIN = 1;
export const LEVEL_MAX = 100;

// The categories the tab names, in the game inventory's order (docs/ui.md section 6.25). Every
// other category, whose game word is missing, repeated or a sentence, is listed under "misc",
// whose word is the game's "Other".
export const CATEGORY_ORDER = [
  "steelsword",
  "silversword",
  "secondary",
  "crossbow",
  "bolt",
  "armor",
  "gloves",
  "pants",
  "boots",
  "upgrade",
  "crafting_schematic",
  "alchemy_recipe",
  "potion",
  "oil",
  "petard",
  "crafting_ingredient",
  "alchemy_ingredient",
  "edibles",
  "book",
  "dye",
  "mask",
  "key",
  "junk",
] as const;
export const OTHER_CATEGORY = "misc";
export type BrowseCategory = (typeof CATEGORY_ORDER)[number] | typeof OTHER_CATEGORY;

const isListed = (category: string): category is (typeof CATEGORY_ORDER)[number] =>
  (CATEGORY_ORDER as ReadonlyArray<string>).includes(category);
export const browseCategory = (category: string | undefined): BrowseCategory =>
  category !== undefined && isListed(category) ? category : OTHER_CATEGORY;

// The school sets first, in the tab's order, then the other set tags.
export const SET_ORDER: ReadonlyArray<ItemSetTag> = [
  "GryphonSet",
  "LynxSet",
  "BearSet",
  "WolfSet",
  "RedWolfSet",
  "ViperSet",
  "VampireSet",
  "NetflixSet",
];

export const ItemSort = Schema.Literals(["level", "name"]);
export type ItemSort = typeof ItemSort.Type;

// A Select value: "any", a quality "1" to "5", or a set tag.
export const QualityChoice = Schema.Union([
  Schema.Literals(["any", "1", "2", "3", "4", "5"]),
  ItemSetTag,
]);
export type QualityChoice = typeof QualityChoice.Type;

export const BrowseFilters = Schema.Struct({
  text: Schema.String,
  category: Schema.String,
  levelFrom: Schema.optionalKey(Schema.Int),
  levelTo: Schema.optionalKey(Schema.Int),
  quality: QualityChoice,
  expansion: Schema.Union([Schema.Literal("all"), Expansion]),
  sort: ItemSort,
  // Only what the chosen save holds anywhere (docs/ui.md 6.25); ignored without one.
  owned: Schema.optionalKey(Schema.Boolean),
  // Only the items whose level follows the player's, or only those with a fixed one (6.25.2).
  autoLevel: Schema.optionalKey(AutoLevelChoice),
});
export type BrowseFilters = typeof BrowseFilters.Type;

export const ALL_CATEGORIES = "all";
export const NO_FILTERS: BrowseFilters = {
  text: "",
  category: ALL_CATEGORIES,
  quality: "any",
  expansion: "all",
  sort: "level",
};

export interface BrowseRow {
  readonly item: SearchItem;
  readonly name: string;
}

const isSetTag = Schema.is(ItemSetTag);

export function matchesLevel(
  item: { readonly level?: number | undefined; readonly levelMax?: number | undefined },
  from?: number,
  to?: number,
): boolean {
  if (from === undefined && to === undefined) return true;
  if (from !== undefined && to !== undefined && from > to) return false;
  if (item.level === undefined) return false;
  const high = item.levelMax ?? item.level;
  return (from === undefined || high >= from) && (to === undefined || item.level <= to);
}

export function matchesQuality(
  item: { readonly quality?: number | undefined; readonly setTag?: ItemSetTag | undefined },
  choice: QualityChoice,
): boolean {
  if (choice === "any") return true;
  if (isSetTag(choice)) return item.setTag === choice;
  // The game reads an item with no quality as common.
  return (item.quality ?? 1) === Number(choice);
}

const collators = new Map<string, Intl.Collator>();
export const collatorOf = (language: string | undefined): Intl.Collator => {
  const key = language ?? "";
  const known = collators.get(key) ?? new Intl.Collator(language);
  collators.set(key, known);
  return known;
};

interface LastRows {
  readonly strings: StringsFile | undefined;
  readonly catalog: ItemCatalogFile | undefined;
  readonly key: string;
  readonly rows: ReadonlyArray<BrowseRow>;
}
const lastRows = new WeakMap<SearchFile, LastRows>();

const definitionsOf = memoize((catalog: ItemCatalogFile) => {
  const byName = new Map<
    StringId,
    { readonly categories: Set<string>; readonly expansions: Set<string> }
  >();
  for (const { nameStringId, category, expansion } of catalog.items) {
    if (nameStringId === undefined) continue;
    const known = byName.get(nameStringId) ?? { categories: new Set(), expansions: new Set() };
    known.categories.add(browseCategory(category));
    known.expansions.add(expansion ?? "base");
    byName.set(nameStringId, known);
  }
  return byName;
});

// Keep the last result per file so unrelated renders do not refilter the list.
export function browseRows(
  file: SearchFile,
  filters: BrowseFilters,
  strings: StringsFile | undefined,
  language: string | undefined,
  catalog?: ItemCatalogFile,
): ReadonlyArray<BrowseRow> {
  const key = `${language ?? ""} ${JSON.stringify(filters)}`;
  const last = lastRows.get(file);
  if (
    last !== undefined &&
    last.strings === strings &&
    last.catalog === catalog &&
    last.key === key
  )
    return last.rows;
  const rows = sortedRows(file, filters, strings, language, catalog);
  lastRows.set(file, { strings, catalog, key, rows });
  return rows;
}

function sortedRows(
  file: SearchFile,
  filters: BrowseFilters,
  strings: StringsFile | undefined,
  language: string | undefined,
  catalog: ItemCatalogFile | undefined,
): ReadonlyArray<BrowseRow> {
  const matchingName = filterNames(strings, filters.text);
  const definitions = catalog === undefined ? undefined : definitionsOf(catalog);
  const rows = file.items.flatMap((item): ReadonlyArray<BrowseRow> => {
    const others = definitions?.get(item.nameStringId);
    if (
      filters.category !== ALL_CATEGORIES &&
      browseCategory(item.category) !== filters.category &&
      others?.categories.has(filters.category) !== true
    )
      return [];
    if (
      filters.expansion !== "all" &&
      (item.expansion ?? "base") !== filters.expansion &&
      others?.expansions.has(filters.expansion) !== true
    )
      return [];
    if (!matchesQuality(item, filters.quality)) return [];
    if (!matchesLevel(item, filters.levelFrom, filters.levelTo)) return [];
    if (!matchesAutoLevel(autoLevel(item), item.level, filters.autoLevel)) return [];
    const name = matchingName(item.nameStringId);
    if (name === undefined) return [];
    return [{ item, name }];
  });
  const collator = collatorOf(language);
  const byName = (one: BrowseRow, other: BrowseRow) => collator.compare(one.name, other.name);
  if (filters.sort === "name") return rows.toSorted(byName);
  return rows.toSorted((one, other) => {
    const a = one.item.level;
    const b = other.item.level;
    if (a !== b) return a === undefined ? 1 : b === undefined ? -1 : a - b;
    return byName(one, other);
  });
}

const itemWords = (name: string) =>
  /\P{ASCII}/u.test(name) ? tokenize(fold(name)) : (name.toLowerCase().match(/[a-z0-9]+/gu) ?? []);

const wordsByLocale = new WeakMap<
  StringsFile,
  Map<StringId, { name: string; words?: readonly string[] }>
>();

// The journal's word-prefix rule. Index a name only once the user starts filtering.
export function filterNames(strings: StringsFile | undefined, text: string) {
  if (strings === undefined) return () => undefined;
  const terms = tokenize(fold(text));
  const names =
    wordsByLocale.get(strings) ?? new Map<StringId, { name: string; words?: readonly string[] }>();
  wordsByLocale.set(strings, names);
  return (id: StringId) => {
    let cached = names.get(id);
    if (cached === undefined) {
      const name = namedItemText(strings, id);
      if (name === undefined) return undefined;
      cached = { name };
      names.set(id, cached);
    }
    if (terms.length === 0) return cached.name;
    const words = (cached.words ??= itemWords(cached.name));
    return terms.every((term) => words.some((word) => word.startsWith(term)))
      ? cached.name
      : undefined;
  };
}

// The categories the file's items hold, in the tab's order, each with its game word if it has one.
export function browseCategories(
  file: SearchFile,
  wordOf: (id: StringId) => string | undefined,
  extra: ReadonlyArray<string> = [],
  catalog?: ItemCatalogFile,
): ReadonlyArray<{ readonly category: BrowseCategory; readonly name: string | undefined }> {
  const held = new Set(
    [...file.items.map(({ category }) => category), ...extra].map(browseCategory),
  );
  if (catalog !== undefined) {
    const definitions = definitionsOf(catalog);
    for (const { nameStringId } of file.items)
      for (const category of definitions.get(nameStringId)?.categories ?? [])
        held.add(browseCategory(category));
  }
  const order: ReadonlyArray<BrowseCategory> = [...CATEGORY_ORDER, OTHER_CATEGORY];
  return order.flatMap((category) => {
    if (!held.has(category)) return [];
    const word = file.itemLabels?.categories.find((each) => each.category === category);
    const name = word === undefined ? undefined : wordOf(word.nameStringId);
    return [{ category, name }];
  });
}

export const heldSets = (
  file: SearchFile,
  extra: ReadonlyArray<ItemSetTag> = [],
): ReadonlyArray<ItemSetTag> => {
  const held = new Set([...file.items.flatMap(({ setTag }) => setTag ?? []), ...extra]);
  return SET_ORDER.filter((tag) => held.has(tag));
};

export interface GivenThing {
  readonly name: StringId;
  readonly how: SourceHow;
}

export interface SetSources extends ItemSources {
  // What each place gives of the shown items, by its spot index: the item, or the diagram that
  // crafts it, since that is what the place gives.
  readonly given: ReadonlyMap<number, ReadonlyArray<GivenThing>>;
}

const lastSet = new WeakMap<SearchFile, { readonly key: string; readonly sources: SetSources }>();

// The places of several items at once (docs/ui.md section 6.25): each item's own places and those
// of the diagrams and formulae that craft it, one source per place and way it gives. The last list
// is kept per file, so the map's layer keeps its pins.
export function setSources(file: SearchFile, names: ReadonlyArray<StringId>): SetSources {
  const key = names.join(",");
  const known = lastSet.get(file);
  if (known?.key === key) return known.sources;
  const result = gather(file, names, () => false);
  lastSet.set(file, { key, sources: result });
  return result;
}

const lastListed = new WeakMap<
  ItemSources,
  { readonly key: string; readonly sources: SetSources }
>();

// A selected row's places with those of the diagrams that craft it, leaving out the diagrams the
// save has learned (docs/ui.md section 6.25, Where else); undefined when no diagram is left.
export function listedSources(
  file: SearchFile,
  found: ItemSources,
  learned: (diagram: StringId) => boolean,
): SetSources | undefined {
  const wanted = found.crafted.flatMap((at) => {
    const diagram = file.items[at]?.nameStringId;
    return diagram === undefined || learned(diagram) ? [] : [diagram];
  });
  if (wanted.length === 0) return undefined;
  const key = wanted.join(",");
  const known = lastListed.get(found);
  if (known?.key === key) return known.sources;
  const result = gather(file, [found.name], (diagram) => !wanted.includes(diagram));
  lastListed.set(found, { key, sources: result });
  return result;
}

function gather(
  file: SearchFile,
  names: ReadonlyArray<StringId>,
  skip: (diagram: StringId) => boolean,
): SetSources {
  const sources = new Map<string, Source>();
  const given = new Map<number, Array<GivenThing>>();
  const add = (name: StringId, found: ItemSources | undefined) => {
    for (const source of found?.sources ?? []) {
      sources.set(`${source.at} ${source.how}`, source);
      const things = given.get(source.at) ?? [];
      if (!things.some((thing) => thing.name === name && thing.how === source.how))
        things.push({ name, how: source.how });
      given.set(source.at, things);
    }
  };
  for (const name of names) {
    const found = findSources(file, name);
    add(name, found);
    for (const at of found?.crafted ?? []) {
      const diagram = file.items[at];
      if (diagram !== undefined && !skip(diagram.nameStringId))
        add(diagram.nameStringId, findSources(file, diagram.nameStringId));
    }
  }
  const first = names[0] === undefined ? undefined : findSources(file, names[0]);
  return {
    kind: "item",
    name: names[0] ?? ("" as StringId),
    icon: first?.icon,
    quality: first?.quality,
    sources: [...sources.values()].toSorted((one, other) => one.at - other.at),
    crafted: [],
    quests: [],
    given,
  };
}

// What the selected place gives of the shown items, for its card (docs/ui.md section 6.25).
export function givenAt(
  found: SetSources | undefined,
  selected: string | undefined,
): ReadonlyArray<GivenThing> {
  if (found === undefined || selected === undefined) return [];
  const base = baseOf(selected);
  const things = new Map<string, GivenThing>();
  for (const { at, spot } of found.sources) {
    if (baseOf(spot.sel) !== base) continue;
    for (const thing of found.given.get(at) ?? []) things.set(`${thing.name} ${thing.how}`, thing);
  }
  return [...things.values()];
}
