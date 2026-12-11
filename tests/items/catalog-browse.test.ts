import { Schema } from "effect";
import { expect, test } from "vitest";
import { ItemCatalogFile, SearchFile, StringId, StringsFile } from "../../src/data/schema.ts";
import { NO_FILTERS, browseRows } from "../../src/items/browse.ts";
import {
  addedCategories,
  addedEntries,
  addedSets,
  catalogEntry,
  catalogRows,
  listRows,
} from "../../src/items/catalog-browse.ts";

const id = Schema.decodeSync(StringId);
const strings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    "1": "Placed sword",
    "2": "Wolven crossbow",
    "3": "Wolven crossbow diagram",
    "4": "Errand blade",
    "5": "Plain ring",
    "6": "Letter",
    "7": "Quest title",
  },
});
// Only the sword has a search row; the catalogue adds the crossbow (two definitions, one crafted),
// the errand blade (a reward), the ring (no source) and leaves the letter to the journal.
const search = Schema.decodeSync(SearchFile)({
  regions: ["velen"],
  kinds: [],
  spots: [{ _tag: "Container", region: 0, sel: "velen/Container/c", kind: "chest", x: 0, y: 0 }],
  quests: [],
  cards: [],
  random: [],
  items: [
    {
      nameStringId: "1",
      category: "steelsword",
      level: 10,
      sold: [],
      found: [0],
      picked: [],
    },
  ],
});
const catalog = Schema.decodeSync(ItemCatalogFile)({
  items: [
    { id: "sword", nameStringId: "1", category: "steelsword", level: 10, onMap: true },
    {
      id: "crossbow_1",
      nameStringId: "2",
      category: "crossbow",
      quality: 4,
      level: 20,
      setTag: "WolfSet",
      craftedBy: ["crossbow_diagram"],
    },
    { id: "crossbow_2", nameStringId: "2", category: "crossbow", level: 14, levelMax: 24 },
    { id: "crossbow_diagram", nameStringId: "3", category: "crafting_schematic", onMap: true },
    {
      id: "blade",
      nameStringId: "4",
      category: "steelsword",
      level: 5,
      expansion: "blood-and-wine",
      rewardOf: ["q1"],
    },
    { id: "ring", nameStringId: "5", category: "junk" },
    { id: "letter", nameStringId: "6", category: "quest", quest: true, questId: "q1" },
    { id: "nameless", category: "junk" },
  ],
  quests: [{ id: "q1", titleStringId: "7" }],
});
const names = (rows: ReadonlyArray<{ readonly row: { readonly name: string } }>) =>
  rows.map(({ row }) => row.name);

test("a name without a search row is one entry: its levels spanned, its sources joined", () => {
  expect(addedEntries(catalog, search).map(({ nameStringId }) => nameStringId)).toEqual([
    "2",
    "3",
    "4",
    "5",
  ]);
  expect(catalogEntry(catalog, id("2"))).toMatchObject({
    category: "crossbow",
    quality: 4,
    level: 14,
    levelMax: 24,
    setTag: "WolfSet",
    randomLoot: false,
    rewardOf: [],
  });
  expect(catalogEntry(catalog, id("2"))?.craftedBy.map((item) => item.id)).toEqual([
    "crossbow_diagram",
  ]);
  expect(catalogEntry(catalog, id("4"))?.rewardOf).toEqual([{ id: "q1", titleStringId: "7" }]);
  expect(catalogEntry(catalog, id("3"))?.randomLoot).toBe(true);
  const added = addedEntries(catalog, search);
  expect(addedCategories(added)).toEqual(["crossbow", "crafting_schematic", "steelsword", "junk"]);
  expect(addedSets(added)).toEqual(["WolfSet"]);
});

test("the added rows pass the tab's filters: category, level, quality, set, expansion and text", () => {
  const rows = (filters: Partial<typeof NO_FILTERS>) =>
    catalogRows(catalog, search, { ...NO_FILTERS, ...filters }, strings).map(({ name }) => name);
  expect(rows({})).toEqual([
    "Wolven crossbow",
    "Wolven crossbow diagram",
    "Errand blade",
    "Plain ring",
  ]);
  expect(rows({ category: "crossbow" })).toEqual(["Wolven crossbow"]);
  expect(rows({ levelFrom: 6, levelTo: 15 })).toEqual(["Wolven crossbow"]);
  expect(rows({ quality: "4" })).toEqual(["Wolven crossbow"]);
  expect(rows({ quality: "WolfSet" })).toEqual(["Wolven crossbow"]);
  expect(rows({ expansion: "blood-and-wine" })).toEqual(["Errand blade"]);
  expect(rows({ text: "ring" })).toEqual(["Plain ring"]);
  // The same filters give the same rows, not a new list.
  expect(catalogRows(catalog, search, NO_FILTERS, strings)).toBe(
    catalogRows(catalog, search, NO_FILTERS, strings),
  );
});

test("Source keeps the map rows, the added rows or both, sorted together by level, then name", () => {
  const map = browseRows(search, NO_FILTERS, strings, "en");
  const added = catalogRows(catalog, search, NO_FILTERS, strings);
  expect(names(listRows(map, added, "all", "level", "en"))).toEqual([
    "Errand blade",
    "Placed sword",
    "Wolven crossbow",
    "Plain ring",
    "Wolven crossbow diagram",
  ]);
  expect(names(listRows(map, added, "map", "level", "en"))).toEqual(["Placed sword"]);
  expect(listRows(map, added, "none", "name", "en").map(({ _tag }) => _tag)).toEqual([
    "catalog",
    "catalog",
    "catalog",
    "catalog",
  ]);
  expect(names(listRows(map, added, "all", "name", "en"))).toEqual([
    "Errand blade",
    "Placed sword",
    "Plain ring",
    "Wolven crossbow",
    "Wolven crossbow diagram",
  ]);
});
