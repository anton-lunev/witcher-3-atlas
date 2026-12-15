import { Schema } from "effect";
import { expect, test } from "vitest";
import { LootFile, SearchFile, StringId, StringsFile } from "../../src/data/schema.ts";
import {
  NO_FILTERS,
  OTHER_CATEGORY,
  browseCategories,
  browseRows,
  givenAt,
  heldSets,
  listedSources,
  setSources,
} from "../../src/items/browse.ts";
import { rowId, tabRows } from "../../src/items/row-names.ts";
import { findSources } from "../../src/items/sources.ts";

const id = Schema.decodeSync(StringId);
const NAMES: Readonly<Record<string, string>> = {
  "1": "Griffin silver sword",
  "2": "Griffin silver sword diagram",
  "3": "Rusty silver sword",
  "4": "Arachas mutagen",
  "5": "Toussaint saddle",
  "6": "Silver Sword",
  "7": "Other",
  "8": "Witcher gear",
  "9": "Common item",
};
const nameOf = (name: StringId) => NAMES[name];
const strings = Schema.decodeSync(StringsFile)({ locale: "en", strings: NAMES });
const merchant = (region: number, sel: string) => ({
  _tag: "Merchant" as const,
  region,
  sel,
  pinType: "Blacksmith",
  kinds: ["Blacksmith"],
  x: 1,
  y: 1,
});

// The Griffin sword is crafted only, from a diagram a smith sells and a chest holds; the rusty
// sword is sold by the same smith; the saddle's category has no word of its own.
const file = Schema.decodeSync(SearchFile)({
  regions: ["velen", "skellige"],
  kinds: [],
  spots: [
    merchant(0, "velen/Blacksmith/smith/phase/1"),
    { _tag: "Container", region: 1, sel: "skellige/Container/chest", kind: "chest", x: 2, y: 2 },
  ],
  quests: [],
  items: [
    {
      nameStringId: "1",
      quality: 5,
      category: "silversword",
      level: 24,
      levelMax: 26,
      setTag: "GryphonSet",
      sold: [],
      found: [],
      picked: [],
      crafted: [1],
    },
    {
      nameStringId: "2",
      category: "crafting_schematic",
      level: 24,
      levelMax: 26,
      setTag: "GryphonSet",
      sold: [0],
      found: [1],
      picked: [],
    },
    {
      nameStringId: "3",
      category: "silversword",
      level: 8,
      expansion: "blood-and-wine",
      sold: [0],
      found: [],
      picked: [],
    },
    {
      nameStringId: "4",
      category: "alchemy_ingredient",
      quality: 3,
      sold: [0],
      found: [],
      picked: [],
    },
    { nameStringId: "5", category: "horse_saddle", sold: [0], found: [], picked: [] },
  ],
  cards: [],
  random: [],
  itemLabels: {
    categories: [
      { category: "silversword", nameStringId: "6" },
      { category: OTHER_CATEGORY, nameStringId: "7" },
    ],
    rarity: [
      { quality: 1, nameStringId: "9" },
      { quality: 5, nameStringId: "8" },
    ],
  },
});
const rows = (filters: Partial<typeof NO_FILTERS>) =>
  browseRows(file, { ...NO_FILTERS, ...filters }, strings, "en").map(
    ({ item }) => item.nameStringId,
  );

test("rows sort by level, those without one last, then by name; or by name", () => {
  expect(rows({})).toEqual(["3", "1", "2", "4", "5"]);
  expect(rows({ sort: "name" })).toEqual(["4", "1", "2", "3", "5"]);
});

test("a level range keeps the items whose range overlaps it, and only items with a level", () => {
  expect(rows({ levelFrom: 20, levelTo: 30 })).toEqual(["1", "2"]);
  expect(rows({ levelFrom: 25 })).toEqual(["1", "2"]);
  expect(rows({ levelTo: 10 })).toEqual(["3"]);
  expect(rows({ levelFrom: 27 })).toEqual([]);
});

test("category, quality, school set, expansion and text narrow the rows", () => {
  expect(rows({ category: "silversword" })).toEqual(["3", "1"]);
  // A category without a clean word of its own is listed under Other.
  expect(rows({ category: OTHER_CATEGORY })).toEqual(["5"]);
  expect(rows({ quality: "5" })).toEqual(["1"]);
  // An item without a quality is common, as the game reads it.
  expect(rows({ quality: "1" })).toEqual(["3", "2", "5"]);
  expect(rows({ quality: "GryphonSet" })).toEqual(["1", "2"]);
  expect(rows({ expansion: "blood-and-wine" })).toEqual(["3"]);
  expect(rows({ expansion: "base" })).toEqual(["1", "2", "4", "5"]);
  expect(rows({ text: "silver sw" })).toEqual(["3", "1", "2"]);
});

test("the categories follow the game inventory's order, Other last, named by the game's words", () => {
  expect(browseCategories(file, nameOf)).toEqual([
    { category: "silversword", name: "Silver Sword" },
    // A category the game names nowhere has no word here; the tab gives it the atlas's own.
    { category: "crafting_schematic", name: undefined },
    { category: "alchemy_ingredient", name: undefined },
    { category: OTHER_CATEGORY, name: "Other" },
  ]);
  expect(heldSets(file)).toEqual(["GryphonSet"]);
});

test("a set's places are its items' and their diagrams', each once, and a card names what it gives", () => {
  const found = setSources(file, [id("1"), id("3")]);
  expect(found.sources.map(({ at, how }) => `${at} ${how}`)).toEqual(["0 sold", "1 found"]);
  // The smith is chosen at another of its places; it sells the diagram and the rusty sword.
  expect(givenAt(found, "velen/Blacksmith/smith/phase/2")).toEqual([
    { name: "2", how: "sold" },
    { name: "3", how: "sold" },
  ]);
  expect(givenAt(found, "skellige/Container/chest")).toEqual([{ name: "2", how: "found" }]);
  expect(givenAt(found, undefined)).toEqual([]);
});

test("a selected crafted item adds its diagram's places, unless the save has learned it", () => {
  const sword = findSources(file, id("1"));
  if (sword === undefined) throw new Error("The fixture has no Griffin sword");
  const found = listedSources(file, sword, () => false);
  expect(found?.sources.map(({ at, how }) => `${at} ${how}`)).toEqual(["0 sold", "1 found"]);
  // The smith's card names the diagram it sells, and the same answer comes back for the pins.
  expect(givenAt(found, "velen/Blacksmith/smith/phase/1")).toEqual([{ name: "2", how: "sold" }]);
  expect(listedSources(file, sword, () => false)).toBe(found);
  expect(listedSources(file, sword, (diagram) => diagram === id("2"))).toBeUndefined();
  const rusty = findSources(file, id("3"));
  expect(rusty && listedSources(file, rusty, () => false)).toBeUndefined();
});

test("identical names and places keep both rows when only one variant scales", () => {
  const twin = file.items[2]!;
  const labels = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { "3": "Rusty silver sword", "10": "Rusty silver sword" },
  });
  const loot = Schema.decodeSync(LootFile)({ files: [], tables: [], items: [] });
  const gear = { stat: "SilverDamage" } as const;
  const search = Schema.decodeSync(SearchFile)({
    ...file,
    items: [
      twin,
      {
        ...twin,
        nameStringId: "10",
        gear: {
          ...gear,
          variants: [
            gear,
            {
              ...gear,
              autogen: {
                where: "range",
                levelMin: 8,
                levelMax: 8,
                levelBonus: 0,
                base: { min: 90, max: 90 },
                perLevel: { min: 10, max: 10 },
              },
            },
          ],
        },
      },
    ],
  });
  const filtered = (autoLevel: "only" | "fixed") =>
    tabRows(search, undefined, loot, labels, { ...NO_FILTERS, autoLevel }, "all", "en").map(rowId);
  expect(filtered("fixed")).toEqual(["3"]);
  expect(filtered("only")).toEqual(["10"]);
});
