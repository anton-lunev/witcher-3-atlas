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
  withCatalogStrings,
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

test("language and text changes replace cached map and catalogue names", () => {
  const ru = Schema.decodeSync(StringsFile)({
    locale: "ru",
    strings: { "1": "Меч", "2": "Арбалет" },
  });
  const rows = (locale: StringsFile, text: string) => {
    const filters = { ...NO_FILTERS, text };
    return names(
      listRows(
        browseRows(search, filters, locale, locale.locale),
        catalogRows(catalog, search, filters, locale),
        "all",
        "level",
        locale.locale,
      ),
    );
  };
  expect(rows(strings, "placed")).toEqual(["Placed sword"]);
  expect(rows(ru, "placed")).toEqual([]);
  expect(rows(ru, "")).toEqual(["Меч", "Арбалет"]);
  expect(rows(ru, "ар")).toEqual(["Арбалет"]);
  expect(rows(strings, "ring")).toEqual(["Plain ring"]);
});

test("a different search region or catalogue replaces the listed definitions", () => {
  const other = { ...search, regions: [], items: [] };
  const added = (file: SearchFile) => addedEntries(catalog, file).map((row) => row.nameStringId);
  expect(added(search)).not.toContain("1");
  expect(added(other)).toContain("1");
  expect(added(search)).not.toContain("1");
  expect(catalogEntry(catalog, id("2"))?.level).toBe(14);
  const changed = { ...catalog, items: catalog.items.filter((item) => item.id !== "crossbow_2") };
  expect(catalogEntry(changed, id("2"))?.level).toBe(20);
  expect(catalogEntry(catalog, id("2"))?.level).toBe(14);
});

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
    rewardOf: [],
  });
  expect(catalogEntry(catalog, id("2"))?.craftedBy.map((item) => item.id)).toEqual([
    "crossbow_diagram",
  ]);
  expect(catalogEntry(catalog, id("4"))?.rewardOf).toEqual([{ id: "q1", titleStringId: "7" }]);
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

test("a shared name is dropped only when every definition is a quest's, and filters match any definition", () => {
  const shared = Schema.decodeSync(ItemCatalogFile)({
    items: [
      // A quest's copy of a book anyone can find stays listed through the other copy.
      { id: "book_quest", nameStringId: "6", category: "book", quest: true, questId: "q1" },
      { id: "book", nameStringId: "6", category: "book", expansion: "hearts-of-stone" },
      { id: "only_quest", nameStringId: "7", category: "quest", quest: true, questId: "q1" },
      // The second definition is a crossbow from Blood and Wine that a diagram crafts.
      { id: "bow_1", nameStringId: "2", category: "junk" },
      {
        id: "bow_2",
        nameStringId: "2",
        category: "crossbow",
        expansion: "blood-and-wine",
        craftedBy: ["bow_diagram"],
      },
      { id: "bow_3", nameStringId: "2", category: "junk", rewardOf: ["q1"] },
      { id: "bow_diagram", nameStringId: "3", category: "crafting_schematic" },
    ],
    quests: [{ id: "q1", titleStringId: "7" }],
  });
  const rows = (filters: Partial<typeof NO_FILTERS>) =>
    catalogRows(shared, search, { ...NO_FILTERS, ...filters }, strings).map(({ name }) => name);
  expect(rows({ sort: "name" }).toSorted()).toEqual([
    "Letter",
    "Wolven crossbow",
    "Wolven crossbow diagram",
  ]);
  expect(rows({ category: "crossbow" })).toEqual(["Wolven crossbow"]);
  expect(rows({ expansion: "blood-and-wine" })).toEqual(["Wolven crossbow"]);
  expect(rows({ expansion: "hearts-of-stone" })).toEqual(["Letter"]);
  expect(rows({ expansion: "base" }).toSorted()).toEqual([
    "Letter",
    "Wolven crossbow",
    "Wolven crossbow diagram",
  ]);
  const bow = catalogEntry(shared, id("2"));
  expect(bow?.craftedBy.map((item) => item.id)).toEqual(["bow_diagram"]);
  expect(bow?.rewardOf).toEqual([{ id: "q1", titleStringId: "7" }]);
  expect(addedCategories(addedEntries(shared, search))).toEqual([
    "book",
    "junk",
    "crossbow",
    "crafting_schematic",
  ]);
});

test("each quest names one group across definitions: reward, then given, then placed", () => {
  const givers = Schema.decodeSync(ItemCatalogFile)({
    items: [
      { id: "towel_1", nameStringId: "2", category: "pants", rewardOf: ["q1"], givenBy: ["q2"] },
      { id: "towel_2", nameStringId: "2", category: "pants", givenBy: ["q1", "q3"] },
      { id: "towel_3", nameStringId: "2", category: "pants", placedBy: ["q3", "q4"] },
      { id: "note", nameStringId: "3", category: "misc", unnamedQuest: "given" },
      { id: "note_2", nameStringId: "3", category: "misc", placedBy: ["q4"] },
    ],
    quests: ["q1", "q2", "q3", "q4"].map((quest) => ({ id: quest })),
  });
  const towel = catalogEntry(givers, id("2"));
  expect(towel?.rewardOf.map((quest) => quest.id)).toEqual(["q1"]);
  expect(towel?.givenBy.map((quest) => quest.id)).toEqual(["q2", "q3"]);
  expect(towel?.placedBy.map((quest) => quest.id)).toEqual(["q4"]);
  expect(towel?.unnamedQuest).toBeUndefined();
  // A named quest of another definition says more than an unnamed one.
  expect(catalogEntry(givers, id("3"))?.unnamedQuest).toBeUndefined();
});

test("the merged list is kept until its inputs change", () => {
  const map = browseRows(search, NO_FILTERS, strings, "en");
  const added = catalogRows(catalog, search, NO_FILTERS, strings);
  const first = listRows(map, added, "all", "level", "en");
  expect(listRows(map, added, "all", "level", "en")).toBe(first);
  expect(listRows(map, added, "all", "name", "en")).not.toBe(first);
});

test("the catalogue's texts fill only the IDs the page's own locale lacks", () => {
  const arabic = Schema.decodeSync(StringsFile)({
    locale: "ar",
    strings: { "1": "سيف موضوع" },
  });
  const catalogTexts = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { "1": "Placed sword", "5": "Plain ring" },
  });
  const merged = withCatalogStrings(arabic, catalogTexts);
  expect(merged).toEqual({ locale: "ar", strings: { "1": "سيف موضوع", "5": "Plain ring" } });
  expect(withCatalogStrings(arabic, catalogTexts)).toBe(merged);
  expect(withCatalogStrings(undefined, catalogTexts)).toBe(catalogTexts);
});

test("generated name groups preserve the original level range and quest priority", () => {
  const file = Schema.decodeSync(ItemCatalogFile)({
    quests: Array.from({ length: 23 }, (_, i) => ({ id: "q" + i })),
    items: Array.from({ length: 500 }, (_, i) => ({
      id: "item" + i,
      nameStringId: String((i % 41) + 1),
      category: "junk",
      ...(i % 7 ? { level: (i % 20) + 1 } : {}),
      ...(i % 5 || i % 7 === 0 ? {} : { levelMax: 40 }),
      rewardOf: ["q" + (i % 13)],
      givenBy: ["q" + (i % 17)],
      placedBy: ["q" + (i % 23)],
    })),
  });
  for (const name of new Set(file.items.map((item) => item.nameStringId))) {
    if (name === undefined) continue;
    const items = file.items.filter((item) => item.nameStringId === name);
    const rewards = [...new Set(items.flatMap((item) => item.rewardOf ?? []))];
    const given = [...new Set(items.flatMap((item) => item.givenBy ?? []))].filter(
      (q) => !rewards.includes(q),
    );
    const placed = [...new Set(items.flatMap((item) => item.placedBy ?? []))].filter(
      (q) => !rewards.includes(q) && !given.includes(q),
    );
    const entry = catalogEntry(file, name);
    expect(entry?.level).toBe(Math.min(...items.flatMap((item) => item.level ?? [])));
    expect(entry?.levelMax).toBe(
      Math.max(...items.flatMap((item) => item.levelMax ?? item.level ?? [])),
    );
    expect(entry?.rewardOf.map((q) => q.id)).toEqual(rewards);
    expect(entry?.givenBy.map((q) => q.id)).toEqual(given);
    expect(entry?.placedBy.map((q) => q.id)).toEqual(placed);
    expect(catalogEntry(file, name)).toBe(entry);
  }
});
