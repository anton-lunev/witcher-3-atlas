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
// Two definitions share the trophy's name; the giant's weights are not whole numbers.
const loot = Schema.decodeUnknownSync(LootFile)({
  files: [{ bundle: "b", depotPath: "def_loot_quests.xml", contentHash: "0000000000000000" }],
  items: [
    { id: "trophy", nameStringId: "1", category: "trophy", quest: false },
    { id: "trophy_2", nameStringId: "1", category: "trophy", quest: false },
    { id: "bread", nameStringId: "2", category: "edibles", quest: false },
  ],
  tables: [
    table("_monster__Giant", { _tag: "Creature", name: "Giant" }, [
      stated("trophy", 4.17),
      stated("bread", 95.83),
    ]),
    table("_monster__Wolf", { _tag: "Creature", name: "Wolf", nameStringId: "9" }, [
      stated("trophy", 1),
      stated("trophy_2", 2),
      stated("bread", 7),
    ]),
    table("q101_reward", { _tag: "Quest", quest: "q101" }, [stated("trophy", 1)]),
    table("q999_reward", { _tag: "Quest" }, [stated("trophy", 1)]),
    table("_store__smith", { _tag: "Shop" }, [stated("trophy", 1)]),
    table("plain", undefined, [stated("bread", 1)]),
  ],
  quests: [{ id: "q101", titleStringId: "8" }],
});

test("the trophy's ways: creatures with a chance only when it reads cleanly, quests, a shop", () => {
  expect(lootWays(loot, id("1"))).toEqual({
    creatures: [
      { name: "Giant", nameStringId: undefined, chance: undefined },
      // Both definitions of the name count: 1 + 2 of 10.
      { name: "Wolf", nameStringId: "9", chance: { weight: 3, total: 10 } },
    ],
    manyCreatures: false,
    quests: [{ id: "q101", titleStringId: "8" }],
    questLoot: true,
    shop: true,
    containers: false,
  });
});

test("a table with no giver gives no way, and a name no table holds has none", () => {
  expect(hasLootWays(lootWays(loot, id("2")))).toBe(true);
  expect(lootWays(loot, id("2")).creatures.map(({ name }) => name)).toEqual(["Giant", "Wolf"]);
  expect(hasLootWays(lootWays(loot, id("7")))).toBe(false);
});
