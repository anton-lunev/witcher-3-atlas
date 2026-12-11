import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { ItemCatalogFile, LootFile, SearchFile, StringsFile } from "../../src/data/schema.ts";
import { hasLootWays, lootWays } from "../../src/items/loot-ways.ts";
import { readableCreature } from "../../tools/extract/loot-givers.ts";
import { HOUND_GUID, WOLF_GUID } from "../../tools/fixtures/bestiary.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { emptyDir, fixtureGame, loadAtlas, readJson } from "./helpers.ts";

const out = emptyDir();
await runExtract({ gameRoot: fixtureGame(), out, detailRegions: ["fixture-land"] });
const data = loadAtlas(out);
const read = <S extends Schema.ConstraintDecoder<unknown>>(path: string | undefined, schema: S) =>
  Schema.decodeUnknownSync(schema)(readJson(join(out, path ?? "")));
const loot = read(data.atlas.loot, LootFile);
const search = read(data.atlas.search, SearchFile);
const strings = read(data.atlas.locales[0]?.strings, StringsFile);
const catalog = read(data.atlas.itemCatalog, ItemCatalogFile);
const catalogName = (id: string) => catalog.items.find((item) => item.id === id)?.nameStringId;
const giver = (id: string) => loot.tables.find((table) => table.id === id)?.giver;
const nameOf = (id: string) => loot.items.find((item) => item.id === id)?.nameStringId;

test("a creature's name is a readable form of its table, without the quest or living-world code", () => {
  expect(readableCreature("_monster__Werewolf")).toBe("Werewolf");
  expect(readableCreature("_monster__Panther_guardian")).toBe("Panther guardian");
  expect(readableCreature("_monster__blackSpiderBoss")).toBe("black Spider Boss");
  expect(readableCreature("_monster__q701_Bruxa")).toBe("Bruxa");
  expect(readableCreature("_monster__lw_kenny")).toBe("kenny");
});

test("each table names its giver: a creature by its templates' name, a nest's pool, a shop", () => {
  expect(giver("_monster__Werewolf")).toEqual({
    _tag: "Creature",
    name: "Werewolf",
    nameStringId: "9000751",
  });
  expect(Object.entries(strings.strings)).toContainEqual(["9000751", "Werewolf"]);
  // No template names the panther's table: the readable table name stands in.
  expect(giver("_monster__Panther_guardian")).toEqual({
    _tag: "Creature",
    name: "Panther guardian",
  });
  // The nest's table sits with the creatures', but a container draws from it.
  expect(giver("Fixture Nest")).toEqual({ _tag: "Container" });
  expect(giver("_store__fixture_trader")).toEqual({ _tag: "Shop" });
  expect(giver("_monster_add__Fixture_trophies")).toEqual({ _tag: "ManyCreatures" });
  // A nest's pool keeps a nest's giver though no placed container draws from it.
  expect(giver("_monster__Fixture_Nest")).toEqual({ _tag: "Container" });
  expect(giver("q999_fixture_pouch")).toEqual({ _tag: "Quest" });
});

test("a creature table names the bestiary entries whose templates drop it", () => {
  expect(giver("_monster__Fixture_wolf")).toEqual({
    _tag: "Creature",
    name: "Wolf",
    nameStringId: "9001120",
    bestiary: [WOLF_GUID, HOUND_GUID],
  });
  // A table every creature of a kind adds stays the many creatures'.
  expect(giver("_monster_add__Fixture_trophies")).toEqual({ _tag: "ManyCreatures" });
  expect(giver("_monster__Werewolf")).not.toHaveProperty("bestiary");
});

test("an essence lists the creatures that drop it with each entry's chance and the drops per kill", () => {
  const essence = nameOf("Fixture Essence");
  expect(essence).toBeDefined();
  const ways = lootWays(loot, essence!);
  // In the loot file's order of tables, which is by ID.
  expect(ways.creatures).toEqual([
    {
      table: "_monster__Panther_guardian",
      name: "Panther guardian",
      nameStringId: undefined,
      odds: [{ _tag: "Stated", value: 2.5 }],
      rolls: { min: 1, max: 1 },
    },
    {
      table: "_monster__Werewolf",
      name: "Werewolf",
      nameStringId: "9000751",
      odds: [{ _tag: "Stated", value: 35 }],
      rolls: { min: 1, max: 1 },
    },
  ]);
  expect(ways).toMatchObject({ containers: true, shop: false, questLoot: false, quests: [] });
  expect(lootWays(loot, essence!)).toBe(ways);
  // The fixture's nest has no pin, so it is no place the essence may be.
  expect(search.items.find((item) => item.nameStringId === essence)?.mayHold).toBeUndefined();
});

test("an item only a creature drops or only a quest's loot holds has its ways through the catalogue", () => {
  // No placed source names them, so the loot file has no name for either.
  expect(nameOf("Fixture Fang")).toBeUndefined();
  expect(nameOf("Fixture Pouch")).toBeUndefined();
  const fang = catalogName("Fixture Fang");
  const pouch = catalogName("Fixture Pouch");
  expect(search.items.some((item) => item.nameStringId === fang)).toBe(false);
  expect(lootWays(loot, fang!, catalog)).toMatchObject({
    creatures: [
      { name: "Wolf", nameStringId: "9001120", odds: [{ _tag: "Stated", value: 20 }] },
      { name: "Werewolf", nameStringId: "9000751", odds: [{ _tag: "Stated", value: 10 }] },
    ],
    manyCreatures: true,
    containers: true,
    quests: [],
    questLoot: false,
  });
  expect(lootWays(loot, pouch!, catalog)).toMatchObject({
    creatures: [],
    questLoot: true,
    shop: false,
    containers: false,
  });
  // Without the catalogue the loot file alone cannot find them.
  expect(hasLootWays(lootWays(loot, fang!))).toBe(false);
});
