import { Schema } from "effect";
import { expect, test } from "vitest";
import { LootFile, StringId } from "../../src/data/schema.ts";
import { hasLootWays, lootWays } from "../../src/items/loot-ways.ts";

const id = Schema.decodeSync(StringId);
const stated = (item: string, value: number) => ({
  item,
  quantity: { min: 1, max: 1 },
  odds: { _tag: "Stated", value },
});
const table = (name: string, giver: object | undefined, entries: ReadonlyArray<object>) => ({
  id: name,
  rolls: { min: 1, max: 1 },
  entries,
  source: 0,
  ...(giver === undefined ? {} : { giver }),
});
// Two definitions share the trophy's name, and the wolf's table holds both.
const loot = Schema.decodeUnknownSync(LootFile)({
  files: [{ bundle: "b", depotPath: "def_loot_quests.xml", contentHash: "0000000000000000" }],
  items: [
    { id: "trophy", nameStringId: "1", category: "trophy", quest: false },
    { id: "trophy_2", nameStringId: "1", category: "trophy", quest: false },
    { id: "bread", nameStringId: "2", category: "edibles", quest: false },
  ],
  tables: [
    table(
      "_monster__Giant",
      {
        _tag: "Creature",
        name: "Giant",
        bestiary: ["BE570000-00000000-00000000-00000001", "BE570000-00000000-00000000-00000002"],
      },
      [stated("trophy", 4.17), stated("bread", 95.83)],
    ),
    table(
      "_monster__Wolf",
      {
        _tag: "Creature",
        name: "Wolf",
        nameStringId: "9",
        bestiary: ["BE570000-00000000-00000000-00000002"],
      },
      [stated("trophy", 1), stated("trophy_2", 2), stated("bread", 7)],
    ),
    table("q101_reward", { _tag: "Quest", quest: "q101" }, [stated("trophy", 1)]),
    table("q999_reward", { _tag: "Quest" }, [stated("trophy", 1)]),
    table("_store__smith", { _tag: "Shop" }, [stated("trophy", 1)]),
    table("plain", undefined, [stated("bread", 1)]),
  ],
  quests: [{ id: "q101", titleStringId: "8" }],
});

test("the trophy's ways: creatures with the game's chance and drops per kill, quests, a shop", () => {
  expect(lootWays(loot, id("1"))).toEqual({
    creatures: [
      {
        table: "_monster__Giant",
        name: "Giant",
        nameStringId: undefined,
        odds: [{ _tag: "Stated", value: 4.17 }],
        rolls: { min: 1, max: 1 },
      },
      // Each definition rolls on its own, so the name has no one chance.
      {
        table: "_monster__Wolf",
        name: "Wolf",
        nameStringId: "9",
        odds: [{ _tag: "Unstated" }],
        rolls: { min: 1, max: 1 },
      },
    ],
    // Each bestiary entry once, with every table of its templates that holds the item.
    monsters: [
      { entry: "BE570000-00000000-00000000-00000001", tables: ["_monster__Giant"] },
      {
        entry: "BE570000-00000000-00000000-00000002",
        tables: ["_monster__Giant", "_monster__Wolf"],
      },
    ],
    manyCreatures: false,
    quests: [{ id: "q101", titleStringId: "8" }],
    questLoot: true,
    placed: [],
    placedUnknown: false,
    shop: true,
    containers: false,
    herb: false,
  });
});

test("a table with no giver gives no way, and a name no table holds has none", () => {
  expect(hasLootWays(lootWays(loot, id("2")))).toBe(true);
  expect(lootWays(loot, id("2")).creatures.map(({ name }) => name)).toEqual(["Giant", "Wolf"]);
  expect(hasLootWays(lootWays(loot, id("7")))).toBe(false);
});

test("a quest that puts the item in a container is a placing quest, not quest loot", () => {
  const placedLoot = Schema.decodeUnknownSync(LootFile)({
    ...Schema.encodeSync(LootFile)(loot),
    items: [{ id: "note", nameStringId: "3", category: "misc", quest: false }],
    tables: [
      {
        ...table("placed box", { _tag: "Quest", quest: "q101" }, [stated("note", 100)]),
        placed: true,
      },
      { ...table("placed shelf", { _tag: "Quest" }, [stated("note", 100)]), placed: true },
    ],
  });
  const ways = lootWays(placedLoot, id("3"));
  expect(ways).toMatchObject({
    quests: [],
    questLoot: false,
    placed: [{ id: "q101", titleStringId: "8" }],
    placedUnknown: true,
  });
  expect(hasLootWays(ways)).toBe(true);
});
