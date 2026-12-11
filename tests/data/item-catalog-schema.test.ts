import { Schema } from "effect";
import { expect, test } from "vitest";
import { AtlasEntry, ItemCatalogFile } from "../../src/data/schema.ts";

const QUEST = "A0000000-00000000-00000000-00000001";
const catalog = {
  items: [
    {
      id: "Gryphon armor",
      nameStringId: "1",
      category: "armor",
      quality: 5,
      icon: "data/items/gryphon_armor_64x64.0123456789abcdef.webp",
      level: 30,
      levelMax: 34,
      expansion: "blood-and-wine",
      craftedBy: ["Gryphon armor schematic"],
    },
    { id: "Gryphon armor schematic", nameStringId: "2", category: "crafting_schematic" },
    { id: "Errand trophy", nameStringId: "3", category: "trophy", rewardOf: [QUEST] },
    { id: "Bath towel", nameStringId: "6", category: "pants", givenBy: [QUEST] },
    { id: "Errand lantern", nameStringId: "7", category: "misc", placedBy: [QUEST] },
    { id: "Lost note", nameStringId: "8", category: "misc", unnamedQuest: "given" },
    {
      id: "Errand letter",
      nameStringId: "4",
      category: "misc",
      quest: true,
      onMap: true,
      questId: QUEST,
    },
  ],
  quests: [{ id: QUEST, titleStringId: "5" }],
};

test("an item catalogue round-trips through decode and encode", () => {
  const decoded = Schema.decodeUnknownSync(ItemCatalogFile)(catalog);
  expect(Schema.encodeSync(ItemCatalogFile)(decoded)).toEqual(catalog);
});

test("a craft by an item the catalogue does not list fails and names both", () => {
  const items = [{ ...catalog.items[0], craftedBy: ["Lost schematic"] }];
  expect(() => Schema.decodeUnknownSync(ItemCatalogFile)({ ...catalog, items })).toThrow(
    /Gryphon armor is crafted by Lost schematic, which is not listed/,
  );
});

test.each([
  ["rewardOf", { rewardOf: ["A0000000-00000000-00000000-00000009"] }],
  ["questId", { questId: "A0000000-00000000-00000000-00000009" }],
  ["givenBy", { givenBy: ["A0000000-00000000-00000000-00000009"] }],
  ["placedBy", { placedBy: ["A0000000-00000000-00000000-00000009"] }],
])("a %s naming a quest without a title entry fails", (_, field) => {
  const items = [{ id: "Trophy", category: "trophy", ...field }];
  expect(() => Schema.decodeSync(ItemCatalogFile)({ ...catalog, items })).toThrow(
    /Trophy names the quest A0000000-00000000-00000000-00000009, which is not listed/,
  );
});

test.each([[{ levelMax: 34 }], [{ level: 35, levelMax: 34 }]])(
  "a level range %j without a start at or below its end fails",
  (levels) => {
    const items = [{ id: "Armor", category: "armor", ...levels }];
    expect(() => Schema.decodeSync(ItemCatalogFile)({ items, quests: [] })).toThrow(
      /Armor has a level range without its start/,
    );
  },
);

test("an atlas entry may name the item catalogue and a locale's item strings, or neither", () => {
  const entry = {
    schemaVersion: 1,
    gameBuild: "5.0.1145604",
    regions: [],
    locales: [
      {
        tag: "en",
        table: "en",
        strings: "data/strings/en.0123456789abcdef.json",
        itemStrings: "data/strings/items-en.0123456789abcdef.json",
      },
    ],
    coverage: "data/coverage.0123456789abcdef.json",
    legend: "data/legend.0123456789abcdef.json",
    itemCatalog: "data/items/catalog.0123456789abcdef.json",
  };
  const decoded = Schema.decodeUnknownSync(AtlasEntry)(entry);
  expect(Schema.encodeSync(AtlasEntry)(decoded)).toEqual(entry);
  const { itemCatalog: _, ...before } = entry;
  const [locale] = entry.locales;
  expect(() =>
    Schema.decodeUnknownSync(AtlasEntry)({
      ...before,
      locales: [{ tag: locale?.tag, table: locale?.table, strings: locale?.strings }],
    }),
  ).not.toThrow();
});
