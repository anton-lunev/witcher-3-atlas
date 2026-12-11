import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { ItemCatalogFile, LootFile, SearchFile } from "../../src/data/schema.ts";
import { lootWays } from "../../src/items/loot-ways.ts";
import { openGame } from "../../tools/extract/game.ts";
import { runExtract } from "../../tools/extract/run.ts";
import {
  calledWith,
  functionBody,
  readAccountRewards,
  readNewGamePlusSwaps,
  readStartingKnowledge,
} from "../../tools/extract/script-lists.ts";
import { emptyDir, fixtureGame, loadAtlas, readJson } from "./helpers.ts";

const gameRoot = fixtureGame();
const out = emptyDir();
await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
const data = loadAtlas(out);
const read = <S extends Schema.ConstraintDecoder<unknown>>(path: string | undefined, schema: S) =>
  Schema.decodeUnknownSync(schema)(readJson(join(out, path ?? "")));
const loot = read(data.atlas.loot, LootFile);
const search = read(data.atlas.search, SearchFile);
const catalog = read(data.atlas.itemCatalog, ItemCatalogFile);
const row = (id: string) => catalog.items.find((item) => item.id === id);
const searchRow = (id: string) =>
  search.items.find((item) => item.nameStringId === row(id)?.nameStringId);
const table = (id: string) => loot.tables.find((each) => each.id === id);
const LETTER_BOX = "fixtures/containers/fixture_letter_box.w2ent";

test("a placed container's own inventory is a fixed table whose items are found there, with a pin", () => {
  expect(table(LETTER_BOX)).toMatchObject({
    fixed: true,
    giver: { _tag: "Container" },
    entries: [
      { item: "Fixture Letter", odds: { _tag: "Guaranteed" } },
      { item: "Fixture Sword schematic", odds: { _tag: "Guaranteed" } },
    ],
  });
  const letter = searchRow("Fixture Letter");
  expect(letter?.found).toHaveLength(1);
  expect(search.spots[letter?.found[0] ?? -1]).toMatchObject({
    _tag: "Container",
    sel: "fixture-land/Container/W3AnimatedContainer/D1000000-00000000-00000000-00000030",
    x: 30,
    y: -60,
  });
  expect(row("Fixture Letter")?.onMap).toBe(true);
});

test("a person's lootable inventory is dropped by the person, named by the template's display name", () => {
  expect(table("npc 9000760")).toEqual({
    id: "npc 9000760",
    source: expect.any(Number),
    fixed: true,
    rolls: { min: 1, max: 1 },
    giver: { _tag: "Creature", name: "Fixture Bandit", nameStringId: "9000760" },
    entries: [
      { item: "Fixture Cudgel", quantity: { min: 1, max: 1 }, odds: { _tag: "Guaranteed" } },
    ],
  });
  const cudgel = row("Fixture Cudgel")?.nameStringId;
  expect(lootWays(loot, cudgel!, catalog).creatures).toEqual([
    {
      table: "npc 9000760",
      name: "Fixture Bandit",
      nameStringId: "9000760",
      odds: { _tag: "Guaranteed" },
      rolls: undefined,
    },
  ]);
});

test("an item no one gives is marked only from the files: held unlootable, or an NPC's own weapon", () => {
  expect(row("Fixture Halberd")?.notGiven).toBe("unlootable");
  expect(row("Fixture Pike")?.notGiven).toBe("npc-weapon");
  // An item the files say nothing about stays untraced.
  expect(row("Fixture Blade")?.notGiven).toBeUndefined();
});

test("the starting diagrams come from the player's template and the starting script", () => {
  const game = openGame(gameRoot);
  expect([...readStartingKnowledge(game)].toSorted()).toEqual([
    "Fixture Ingot schematic",
    "Fixture Thread schematic",
  ]);
  game.close();
  expect(row("Fixture Thread schematic")?.known).toBe(true);
  expect(row("Fixture Ingot schematic")?.known).toBe(true);
  // A debug function's diagram is not a starting one.
  expect(row("Fixture Sword schematic")?.known).toBeUndefined();
});

test("a New Game+ diagram is found where its base diagram is", () => {
  expect(readNewGamePlusSwaps({ root: gameRoot })).toEqual(
    new Map([["NGP Fixture Sword schematic", "Fixture Sword schematic"]]),
  );
  expect(loot.ngPlus).toEqual([
    { item: "NGP Fixture Sword schematic", base: "Fixture Sword schematic" },
  ]);
  const base = searchRow("Fixture Sword schematic");
  const ngPlus = searchRow("NGP Fixture Sword schematic");
  expect(ngPlus?.ngPlusOf).toBe(search.items.indexOf(base!));
  expect(ngPlus?.found).toEqual(base?.found);
  expect(row("NGP Fixture Sword schematic")?.onMap).toBe(true);
});

test("an account reward comes from the rewards map, a herb table no herb uses has a herb as giver", () => {
  const game = openGame(gameRoot);
  expect([...readAccountRewards(game)]).toEqual(["Fixture Saddle"]);
  game.close();
  expect(row("Fixture Saddle")?.account).toBe(true);
  expect(table("_herb__fixture lotus")?.giver).toEqual({ _tag: "Herb" });
  // A placed herb's table keeps its own giver.
  expect(table("_herb__Fixture root")?.giver).not.toEqual({ _tag: "Herb" });
});

test("a creature table is named by the display name its templates name it with", () => {
  expect(table("_monster__Werewolf")?.giver).toEqual({
    _tag: "Creature",
    name: "Werewolf",
    nameStringId: "9000751",
  });
  expect(data.coverage.sources.find((source) => source.family === "creature-names")).toEqual({
    family: "creature-names",
    found: 3,
    emitted: 1,
    skipped: [{ reason: "no template names the table: a readable form of its ID", count: 2 }],
  });
});

test("a script function's body and the names it passes to a call", () => {
  const source =
    "function A()\n{\n\tif (x) { B('one', true); }\n\tB( 'two' );\n}\nfunction C() { B('three'); }";
  const body = functionBody(source, "A");
  expect(calledWith(body ?? "", "B")).toEqual(["one", "two"]);
  expect(functionBody(source, "D")).toBeUndefined();
});
