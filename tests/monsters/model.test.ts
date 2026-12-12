import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  ItemCatalogFile,
  ItemId,
  LootFile,
  StringId,
  type LootTableId,
} from "../../src/data/schema.ts";
import {
  bestiaryIndex,
  dropsOf,
  entryName,
  familyCounts,
  familyName,
  isNight,
  levelOf,
  minutesOfDay,
  shownParagraphs,
  spawnShown,
  timeSlotOf,
  namedItems,
  upscaledLevel,
} from "../../src/monsters/model.ts";
import { bestiary, monsterStrings, monsters, PARAGRAPH_GUIDS, WOLF } from "./data.ts";

const index = bestiaryIndex(bestiary);
const [wolves, drowners] = monsters.spawns as [
  (typeof monsters.spawns)[number],
  (typeof monsters.spawns)[number],
];
const wolf = index.entries.get(bestiary.entries[0]!.id)!;

test("an entry and a family read the game's text, and an entry without text falls back to its tag", () => {
  expect(entryName(wolf, monsterStrings)).toBe("Fixture Wolf");
  expect(entryName(index.entries.get(bestiary.entries[1]!.id)!, monsterStrings)).toBe(
    "FixtureDrowner",
  );
  expect(familyName(bestiary.families[0]!, monsterStrings)).toBe("Beasts");
  expect(familyName(bestiary.families[0]!, undefined)).toBeUndefined();
});

test("a spawn hides only when every one of its entries' families is hidden", () => {
  expect(spawnShown(wolves, index, [])).toBe(true);
  expect(spawnShown(wolves, index, ["fixturebeasts"])).toBe(false);
  expect(spawnShown(wolves, index, ["fixturenecrophages"])).toBe(true);
  const mixed = { ...wolves, entries: [...wolves.entries, ...drowners.entries] } as typeof wolves;
  expect(spawnShown(mixed, index, ["fixturebeasts"])).toBe(true);
  expect(spawnShown(mixed, index, ["fixturebeasts", "fixturenecrophages"])).toBe(false);
});

test("the families count their region's spawns in the bestiary's order", () => {
  expect(
    familyCounts(monsters)(index).map(({ family, spawns }) => [family.id, spawns]),
  ).toStrictEqual([
    ["fixturebeasts", 1],
    ["fixturenecrophages", 1],
  ]);
});

test("a slot from dusk past midnight to dawn is a night slot", () => {
  const slot = timeSlotOf(wolves)!;
  expect(slot).toStrictEqual({ _tag: "TimeSlot", begin: 75600, end: 18000 });
  expect(isNight(slot)).toBe(true);
  expect(isNight({ _tag: "TimeSlot", begin: 36000, end: 50400 })).toBe(false);
  expect(isNight({ _tag: "TimeSlot", begin: 50400, end: 36000 })).toBe(false);
  // Midnight written as 86,400 reads as 0 (D20): 22:00 to 24:00 is night, as 22:00 to 00:00 is.
  for (const midnight of [0, 86400]) {
    expect(isNight({ _tag: "TimeSlot", begin: 79200, end: midnight })).toBe(true);
    expect(isNight({ _tag: "TimeSlot", begin: midnight, end: 18000 })).toBe(false);
  }
  expect(timeSlotOf(drowners)).toBeUndefined();
  expect(minutesOfDay(75600)).toBe(21 * 60);
  expect(minutesOfDay(86400 + 60)).toBe(1);
});

test("a level range keeps its top only when the templates differ", () => {
  expect(levelOf(wolves.entries[0])).toStrictEqual({ level: 5, levelMax: 7 });
  expect(levelOf(drowners.entries[0])).toStrictEqual({ level: 3, levelMax: undefined });
  expect(levelOf({ entry: wolves.entries[0].entry })).toBeUndefined();
});

test("enemy upscaling raises a level below the player's to it, and a range's top only past it", () => {
  expect(upscaledLevel({ level: 24, levelMax: undefined }, 31)).toStrictEqual({
    level: 31,
    levelMax: undefined,
  });
  expect(upscaledLevel({ level: 24, levelMax: undefined }, 24)).toBeUndefined();
  expect(upscaledLevel({ level: 24, levelMax: undefined }, 10)).toBeUndefined();
  expect(upscaledLevel({ level: 5, levelMax: 7 }, 6)).toStrictEqual({ level: 6, levelMax: 7 });
  expect(upscaledLevel({ level: 5, levelMax: 7 }, 7)).toStrictEqual({
    level: 7,
    levelMax: undefined,
  });
});

test("without a save only the first paragraph shows; a save shows its unlocked ones; spoilers show all", () => {
  expect(shownParagraphs(wolf, undefined, false)).toStrictEqual({
    shown: wolf.descriptions.slice(0, 1),
    hidden: 2,
  });
  expect(
    shownParagraphs(wolf, new Set([PARAGRAPH_GUIDS[0]!, PARAGRAPH_GUIDS[2]!]), false),
  ).toStrictEqual({ shown: [wolf.descriptions[0], wolf.descriptions[2]], hidden: 1 });
  expect(shownParagraphs(wolf, new Set(), false)).toStrictEqual({ shown: [], hidden: 3 });
  expect(shownParagraphs(wolf, undefined, true)).toStrictEqual({
    shown: wolf.descriptions,
    hidden: 0,
  });
  expect(wolf.id).toBe(WOLF);
});

test("drops split into guaranteed, pooled and possible entries by the containers' odds", () => {
  const qty = { min: 1, max: 2 };
  const loot = Schema.decodeSync(LootFile)({
    files: [{ bundle: "fixture", depotPath: "fixture.w2l", contentHash: "0000000000000000" }],
    items: [],
    tables: [
      {
        id: "_monster__Fixture wolf",
        entries: [
          { item: "wolf_pelt", quantity: qty, odds: { _tag: "Guaranteed" } },
          { item: "wolf_liver", quantity: qty, odds: { _tag: "Pool" } },
          { item: "wolf_tooth", quantity: qty, odds: { _tag: "Unstated" } },
          { item: "never", quantity: { min: 0, max: 0 }, odds: { _tag: "Guaranteed" } },
        ],
        rolls: { min: 1, max: 1 },
        source: 0,
      },
      {
        id: "_monster__rare",
        chance: 25,
        entries: [{ item: "rare_trophy", quantity: qty, odds: { _tag: "Guaranteed" } }],
        rolls: { min: 1, max: 1 },
        source: 0,
      },
    ],
    details: [],
    quests: [],
  });
  const tables = new Map(loot.tables.map((table) => [table.id, table]));
  const ids = ["_monster__Fixture wolf", "_monster__rare", "missing"] as Array<LootTableId>;
  const drops = dropsOf(ids, tables);
  expect(drops.guaranteed.map(({ item }) => item)).toStrictEqual(["wolf_pelt"]);
  expect(drops.possible.map(({ item }) => item)).toStrictEqual(["wolf_tooth", "rare_trophy"]);
  expect(drops.pools.map(({ id, rolls, entries }) => [id, rolls, entries.length])).toStrictEqual([
    ["_monster__Fixture wolf", { min: 1, max: 1 }, 1],
  ]); // A table only some of the entry's templates drop gives nothing for sure.
  const some = dropsOf(ids, tables, ["_monster__Fixture wolf" as LootTableId]);
  expect(some.guaranteed).toStrictEqual([]);
  expect(some.possible.map(({ item }) => item)).toStrictEqual([
    "wolf_pelt",
    "wolf_tooth",
    "rare_trophy",
  ]);
  expect(some.pools.map(({ rolls }) => rolls)).toStrictEqual([{ min: 0, max: 1 }]);
});

test("a card item is the loot file's when it names it, else the item catalogue's", () => {
  const catalog = Schema.decodeSync(ItemCatalogFile)({
    items: [
      { id: "fixture_oil", nameStringId: "2", category: "oil" },
      { id: "fixture_bomb", nameStringId: "3", category: "bomb" },
    ],
    quests: [],
  });
  const fromLoot = { nameStringId: Schema.decodeSync(StringId)("1"), category: "oil" };
  const [oil, bomb, nowhere] = ["fixture_oil", "fixture_bomb", "nowhere"].map((id) =>
    Schema.decodeSync(ItemId)(id),
  ) as [ItemId, ItemId, ItemId];
  const ids = [oil, bomb, nowhere];
  const loot = new Map([[oil, fromLoot]]);
  const items = namedItems(ids, loot, catalog);
  expect([...items.keys()]).toStrictEqual(["fixture_oil", "fixture_bomb"]);
  expect(items.get(oil)).toBe(fromLoot);
  expect(items.get(bomb)?.nameStringId).toBe("3");
  expect(namedItems(ids, loot, undefined).size).toBe(1);
  // A loot item without a name gives way to the catalogue's.
  const unnamed = new Map([[bomb, { category: "bomb" }]]);
  expect(namedItems([bomb], unnamed, catalog).get(bomb)?.nameStringId).toBe("3");
  expect(namedItems([bomb], unnamed, undefined).get(bomb)).toStrictEqual({ category: "bomb" });
});

test("a trophy named by the catalogue brings the title of its quest", () => {
  const quest = "A0000000-00000000-00000000-00000009";
  const titled = Schema.decodeSync(ItemCatalogFile)({
    items: [{ id: "fixture_trophy", nameStringId: "4", category: "trophy", questId: quest }],
    quests: [{ id: quest, titleStringId: "5" }],
  });
  const trophy = Schema.decodeSync(ItemId)("fixture_trophy");
  expect(namedItems([trophy], new Map(), titled).get(trophy)).toMatchObject({
    questId: quest,
    questTitleStringId: "5",
  });
});
