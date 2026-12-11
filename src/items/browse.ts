// No browser import: the unit tests run this module in Node.
import { Schema } from "effect";
import {
  Expansion,
  ItemSetTag,
  type SearchFile,
  type SearchItem,
  type StringId,
} from "../data/schema.ts";
import { baseOf } from "../gwent/checklist.ts";
import { matchesFilter } from "../quests/model.ts";
import { type ItemSources, type Source, type SourceHow, findSources } from "./sources.ts";

// docs/ui.md section 6.25: Show on map draws at most this many items' places at once.
export const MAP_ITEMS_MAX = 100;
// docs/ui.md section 6.25: rows are shown a page at a time.
export const ROWS_PER_PAGE = 100;
export const LEVEL_MIN = 1;
export const LEVEL_MAX = 100;

// The categories the tab names, in the game inventory's order (docs/ui.md section 6.25). Every
// other category, whose game word is missing, repeated or a sentence, is listed under "misc",
// whose word is the game's "Other".
export const CATEGORY_ORDER: ReadonlyArray<string> = [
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
];
export const OTHER_CATEGORY = "misc";

export const browseCategory = (category: string | undefined): string =>
  category !== undefined && CATEGORY_ORDER.includes(category) ? category : OTHER_CATEGORY;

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

export function matchesLevel(item: SearchItem, from?: number, to?: number): boolean {
  if (from === undefined && to === undefined) return true;
  if (item.level === undefined) return false;
  const high = item.levelMax ?? item.level;
  return (from === undefined || high >= from) && (to === undefined || item.level <= to);
}

export function matchesQuality(item: SearchItem, choice: QualityChoice): boolean {
  if (choice === "any") return true;
  if (isSetTag(choice)) return item.setTag === choice;
  // The game reads an item with no quality as common.
  return (item.quality ?? 1) === Number(choice);
}

// The listed items, sorted (docs/ui.md section 6.25). A nameless item has no row: it has no view.
export function browseRows(
  file: SearchFile,
  filters: BrowseFilters,
  nameOf: (id: StringId) => string | undefined,
  language: string | undefined,
): ReadonlyArray<BrowseRow> {
  const rows = file.items.flatMap((item): ReadonlyArray<BrowseRow> => {
    if (filters.category !== ALL_CATEGORIES && browseCategory(item.category) !== filters.category)
      return [];
    if (filters.expansion !== "all" && (item.expansion ?? "base") !== filters.expansion) return [];
    if (!matchesQuality(item, filters.quality)) return [];
    if (!matchesLevel(item, filters.levelFrom, filters.levelTo)) return [];
    const name = nameOf(item.nameStringId);
    if (name === undefined || !matchesFilter(name, filters.text)) return [];
    return [{ item, name }];
  });
  const collator = new Intl.Collator(language);
  const byName = (one: BrowseRow, other: BrowseRow) => collator.compare(one.name, other.name);
  if (filters.sort === "name") return rows.toSorted(byName);
  return rows.toSorted((one, other) => {
    const a = one.item.level;
    const b = other.item.level;
    if (a !== b) return a === undefined ? 1 : b === undefined ? -1 : a - b;
    return byName(one, other);
  });
}

// The categories the file's items hold, in the tab's order, each with its game word.
export function browseCategories(
  file: SearchFile,
  wordOf: (id: StringId) => string | undefined,
): ReadonlyArray<{ readonly category: string; readonly name: string }> {
  const held = new Set(file.items.map(({ category }) => browseCategory(category)));
  return [...CATEGORY_ORDER, OTHER_CATEGORY].flatMap((category) => {
    if (!held.has(category)) return [];
    const word = file.itemLabels?.categories.find((each) => each.category === category);
    const name = word === undefined ? undefined : wordOf(word.nameStringId);
    return [{ category, name: name ?? category }];
  });
}

export const heldSets = (file: SearchFile): ReadonlyArray<ItemSetTag> => {
  const held = new Set(file.items.flatMap(({ setTag }) => setTag ?? []));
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

const bySets = new WeakMap<SearchFile, Map<string, SetSources>>();

// The places of several items at once (docs/ui.md section 6.25): each item's own places and those
// of the diagrams and formulae that craft it, one source per place and way it gives. Cached per
// file and list, so the map's layer keeps its pins.
export function setSources(file: SearchFile, names: ReadonlyArray<StringId>): SetSources {
  const key = names.join(",");
  const cached = bySets.get(file) ?? new Map<string, SetSources>();
  bySets.set(file, cached);
  const known = cached.get(key);
  if (known !== undefined) return known;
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
      if (diagram !== undefined) add(diagram.nameStringId, findSources(file, diagram.nameStringId));
    }
  }
  const first = names[0] === undefined ? undefined : findSources(file, names[0]);
  const result: SetSources = {
    kind: "item",
    name: names[0] ?? ("" as StringId),
    icon: first?.icon,
    quality: first?.quality,
    sources: [...sources.values()].toSorted((one, other) => one.at - other.at),
    crafted: [],
    quests: [],
    given,
  };
  cached.set(key, result);
  return result;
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
