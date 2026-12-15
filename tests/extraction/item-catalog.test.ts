import { expect, test } from "vitest";
import { SearchFile, StringsFile } from "../../src/data/schema.ts";
import { TEST_ITEM } from "../../tools/extract/item-catalog.ts";
import { keyHash } from "../../tools/extract/locales.ts";
import { useNameKey } from "../../tools/extract/loot.ts";
import { extractItems } from "./fixture-atlas.ts";

const { data, read, catalog, loot, row, detail } = await extractItems();
const itemStrings = read(data.atlas.locales[0]?.itemStrings, StringsFile);
const shipped = new Map<string, string>(Object.entries(data.strings.strings));

test("the catalogue lists every named item and every item a map source gives, sorted by ID", () => {
  const ids = catalog.items.map((each) => each.id);
  expect(ids).toEqual(ids.toSorted());
  for (const each of loot.items.filter((entry) => entry.nameStringId !== undefined)) {
    expect(row(each.id), each.id).toMatchObject({ nameStringId: each.nameStringId, onMap: true });
  }
  expect(row("Fixture Gryphon Armor")?.onMap).toBeUndefined();
});

test("an item only a diagram crafts is a whole item: its row, its level and its tooltip", () => {
  expect(loot.items.find((each) => each.id === "Fixture Gryphon Armor")).toBeUndefined();
  expect(row("Fixture Gryphon Armor")).toEqual({
    id: "Fixture Gryphon Armor",
    nameStringId: "9000740",
    category: "armor",
    quality: 5,
    level: 30,
    levelMax: 34,
    setTag: "GryphonSet",
    scales: "range",
    craftedBy: ["Fixture Gryphon Armor schematic"],
  });
  expect(detail("Fixture Gryphon Armor")).toMatchObject({ level: 30, levelMax: 34 });
  expect(detail("Fixture Gryphon Armor schematic")?.craft?.crafted.item).toBe(
    "Fixture Gryphon Armor",
  );
  expect(row("Fixture Sword")?.craftedBy).toEqual(["Fixture Sword schematic"]);
});

test("a row says whether its level follows the player's, as its tooltip's scaling", () => {
  // `Autogen` alone: the player's level wherever it is had.
  expect(detail("Fixture Gloves")?.scaling?.where).toBe("everywhere");
  expect(row("Fixture Gloves")?.scales).toBe("everywhere");
  // With `AutogenUseLevelRange`: held to the item's range where it is found.
  expect(detail("Fixture Armor")?.scaling?.where).toBe("merchants");
  expect(row("Fixture Armor")?.scales).toBe("range");
  // No `Autogen`: a fixed level.
  expect(row("Fixture Sword")?.scales).toBeUndefined();
  expect(catalog.items.filter((each) => each.scales !== undefined).map((each) => each.id)).toEqual([
    "Fixture Armor",
    "Fixture Gloves",
    "Fixture Gryphon Armor",
  ]);
  // A shown loot item carries the same, for a card's line.
  const shown = (id: string) => loot.items.find((each) => each.id === id);
  for (const id of ["Fixture Armor", "Fixture Gloves", "Fixture Sword"])
    expect(shown(id)?.scales, id).toBe(row(id)?.scales);
  expect(loot.items.filter((each) => each.scales !== undefined).map((each) => each.id)).toEqual([
    "Fixture Armor",
    "Fixture Gloves",
  ]);
});

test("an item with no name that a diagram crafts is still in the catalogue, with no name text", () => {
  const hood = row("Fixture Hood");
  expect(hood).toMatchObject({ category: "armor", craftedBy: ["Fixture Hood schematic"] });
  expect(hood?.nameStringId).toBeUndefined();
  expect(row("Fixture Hood schematic")?.nameStringId).toBe(
    row("Fixture Crossbow schematic")?.nameStringId,
  );
});

test("an item only a quest reward gives names that quest, with its title", () => {
  expect(row("Fixture Trophy")).toMatchObject({
    nameStringId: "9000742",
    rewardOf: ["A0000000-00000000-00000000-00000001"],
  });
  expect(catalog.quests).toEqual([
    { id: "A0000000-00000000-00000000-00000001", titleStringId: "9000400" },
    // Quest 2 plays a scene that gives the bell (tests/extraction/quest-givers.test.ts).
    { id: "A0000000-00000000-00000000-00000002", titleStringId: "9000413" },
  ]);
  expect(row("Fixture Seal")?.questId).toBe("A0000000-00000000-00000000-00000001");
});

test("a test item and an item with no name are left out and counted", () => {
  expect(TEST_ITEM.test("axe_test")).toBe(true);
  expect(TEST_ITEM.test("Test Player Override Sword")).toBe(true);
  expect(TEST_ITEM.test("Potestaquisitor")).toBe(false);
  expect(TEST_ITEM.test("mq7006_contest")).toBe(false);
  expect(row("fixture_sword_test")).toBeUndefined();
  expect(row("Fixture Scabbard")).toBeUndefined();
  expect(data.coverage.sources.find((source) => source.family === "item-catalog")).toEqual({
    family: "item-catalog",
    found: 57,
    emitted: 54,
    skipped: [
      { reason: "a test item (TEST_ITEM)", count: 1 },
      // The scabbard and the wolf's claws.
      { reason: "no name text in the English table", count: 2 },
    ],
  });
});

test("texts only catalogue items need go to the item strings, never to the strings file", () => {
  expect(itemStrings.strings).toEqual({
    "9000740": "Fixture Gryphon Armor",
    "9000741": "Diagram: Fixture Gryphon Armor",
    "9000742": "Fixture Trophy",
    "9000743": "A grateful errand-giver's token.",
    "9000746": "Fixture Blade",
    "9000753": "Fixture Fang",
    "9000754": "Fixture Pouch",
    "9000762": "Fixture Cudgel",
    "9000763": "Fixture Halberd",
    "9000764": "Diagram: Fixture Thread",
    "9000765": "Diagram: Fixture Ingot",
    "9000767": "Fixture Saddle",
    "9000768": "Fixture Lotus",
    "9000769": "Fixture Pike",
    "9000771": "Fixture Pelt",
    "9000773": "Fixture Badge",
    "9000774": "Fixture Blinders",
    "9000780": "Fixture Towel",
    "9000781": "Fixture Ring",
    "9000782": "Fixture Lantern",
    "9000783": "Fixture Notice",
    "9000784": "Fixture Medal",
    "9000785": "Fixture Spear",
    "9000786": "Fixture Cup",
    "9000787": "Fixture Pebble",
    "9000788": "Fixture Bell",
    "9000789": "Fixture Rope",
    "9000790": "Fixture Trinket",
    "9000791": "Fixture Club",
    "9001140": "Fixture Beast Oil",
    "9001141": "Enhanced Fixture Beast Oil",
    "9001142": "Fixture Vampire Oil",
    "9001143": "Fixture wolf trophy",
    "9001144": "Fixture bat mutagen",
  });
  for (const id of Object.keys(itemStrings.strings)) expect(shipped.has(id), id).toBe(false);
  expect(detail("Fixture Trophy")?.descriptionStringId).toBe("9000743");
  // A shown item's texts stay in the strings file, as before.
  expect(shipped.get("9000702")).toBe("Fixture Sword");
});

test("the search index gives no row to an item with no place", () => {
  const search = read(data.atlas.search, SearchFile);
  const names = new Set<string>(search.items.map((each) => each.nameStringId));
  for (const id of ["9000740", "9000741", "9000742"]) expect(names.has(id), id).toBe(false);
});

test("a name key is marked only when its English text says something", () => {
  const marked: Array<string> = [];
  const context = {
    english: {
      version: 164 as const,
      languageKey: 0,
      strings: new Map([
        [1, "Fixture Sword"],
        [2, "  "],
        [3, ""],
      ]),
      keys: new Map([
        [keyHash("named"), 1],
        [keyHash("blank"), 2],
        [keyHash("empty"), 3],
      ]),
    },
    useKey: (key: string) => {
      marked.push(key);
      return undefined;
    },
  };
  for (const key of ["named", "blank", "empty", "absent", undefined]) useNameKey(context, key);
  expect(marked).toEqual(["named"]);
});
