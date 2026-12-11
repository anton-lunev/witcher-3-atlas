import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { ItemCatalogFile, LootFile, SearchFile } from "../../src/data/schema.ts";
import { lootWays } from "../../src/items/loot-ways.ts";
import { openGame } from "../../tools/extract/game.ts";
import { createTemplateLootReader, fixedTableId } from "../../tools/extract/loot-placements.ts";
import { runExtract } from "../../tools/extract/run.ts";
import {
  calledWith,
  functionBody,
  readAccountRewards,
  readNewGamePlusSwaps,
  newGamePlusSwaps,
  readStartingKnowledge,
} from "../../tools/extract/script-lists.ts";
import { mergeRepeats, personTable, votedName } from "../../tools/extract/template-scan.ts";
import { inventoryTemplate } from "../../tools/fixtures/inventories.ts";
import { emptyDir, fixtureGame, gameWith, loadAtlas, readJson } from "./helpers.ts";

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
const LETTER_BOX = fixedTableId("fixtures/containers/fixture_letter_box.w2ent");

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
  // The table is named by a short hash; the template's path is in the loot file's files once.
  expect(LETTER_BOX).toMatch(/^inventory [0-9a-f]{8}$/u);
  expect(
    loot.files.filter((file) => file.depotPath.endsWith("fixture_letter_box.w2ent")),
  ).toHaveLength(1);
});

test("a person's lootable inventory is dropped by the person: sure only when every template of the name carries it", () => {
  // Three bandit templates: all carry the badge, one the cudgel, so the cudgel only may drop.
  expect(table("npc 9000760")).toEqual({
    id: "npc 9000760",
    source: expect.any(Number),
    fixed: true,
    rolls: { min: 2, max: 2 },
    giver: { _tag: "Creature", name: "Fixture Bandit", nameStringId: "9000760" },
    entries: [
      { item: "Fixture Badge", quantity: { min: 1, max: 1 }, odds: { _tag: "Guaranteed" } },
      { item: "Fixture Cudgel", quantity: { min: 1, max: 1 }, odds: { _tag: "Unstated" } },
    ],
  });
  const cudgel = row("Fixture Cudgel")?.nameStringId;
  expect(lootWays(loot, cudgel!, catalog).creatures).toEqual([
    {
      table: "npc 9000760",
      name: "Fixture Bandit",
      nameStringId: "9000760",
      odds: [{ _tag: "Unstated" }],
      rolls: undefined,
    },
  ]);
});

test("a person's item carried with another chance or quantity by one template is no sure drop", () => {
  const entry = (item: string, probability?: number, max = 1) => ({
    item,
    quantity: { min: 1, max },
    probability,
    lootable: true,
  });
  const drawn = personTable(
    "npc 1",
    0,
    [
      [entry("a"), entry("b", 50), entry("c")],
      [entry("a"), entry("b", 40), entry("c", undefined, 3)],
    ],
    2,
  ).entries.map(({ item, chance, quantity }) => [item, chance, quantity.max]);
  expect(drawn).toEqual([
    ["a", undefined, 1],
    ["b", -1, 1],
    ["c", -1, 3],
  ]);
});

test("an item a template lists twice is one entry: the higher chance, the wider quantity", () => {
  const entry = (item: string, probability: number | undefined, min: number, max: number) => ({
    item,
    quantity: { min, max },
    probability,
    lootable: true,
  });
  expect(
    mergeRepeats([
      entry("a", 20, 1, 1),
      entry("b", 10, 2, 2),
      entry("a", 60, 2, 3),
      entry("b", undefined, 1, 1),
    ]).map(({ item, probability, quantity }) => [item, probability, quantity.min, quantity.max]),
  ).toEqual([
    ["a", 60, 1, 3],
    ["b", undefined, 1, 2],
  ]);
});

test("an item no one gives is marked only from the files: held unlootable, or an NPC's own weapon", () => {
  expect(row("Fixture Halberd")?.notGiven).toBe("unlootable");
  expect(row("Fixture Pike")?.notGiven).toBe("npc-weapon");
  // A horse's unlootable tack, like a merchant's stock, says nothing about whether the game gives it.
  expect(row("Fixture Blinders")?.notGiven).toBeUndefined();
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
  // A tie of one vote each: the creatures' folder wins over the lower string ID, and the name is
  // the game's, not the readable "Fixture hound".
  expect(table("_monster__Fixture_hound")?.giver).toEqual({
    _tag: "Creature",
    name: "Fixture Warg",
    nameStringId: "9000772",
  });
  expect(data.coverage.sources.find((source) => source.family === "creature-names")).toEqual({
    family: "creature-names",
    found: 4,
    emitted: 2,
    skipped: [{ reason: "no template names the table: a readable form of its ID", count: 2 }],
  });
});

test("the vote: most votes, then more from the creatures' folder, then the lowest string ID", () => {
  const tally = (...votes: ReadonlyArray<readonly [number, number, number]>) =>
    new Map(votes.map(([id, all, own]) => [id, { all, own }]));
  expect(votedName(tally([7, 1, 1], [5, 2, 0]))).toBe(5);
  expect(votedName(tally([7, 2, 1], [5, 2, 0]))).toBe(7);
  expect(votedName(tally([7, 2, 1], [5, 2, 1]))).toBe(5);
  expect(votedName(new Map())).toBeUndefined();
});

test("the New Game+ swaps read a block or one statement, and reject a shape they cannot read", () => {
  const swaps = newGamePlusSwaps(
    [
      "if ( itemName == 'A' && !inv.HasItem('NGP A') ) { inv.AddAnItem( 'NGP A', 1); SetIsQuestContainer( true ); }",
      "if ( itemName == 'B' ) inv.AddAnItem('NGP B', 1);",
      "if ( other ) { inv.AddAnItem('Not a swap'); }",
    ].join("\n"),
  );
  expect(swaps).toEqual(
    new Map([
      ["NGP A", "A"],
      ["NGP B", "B"],
    ]),
  );
  expect(() =>
    newGamePlusSwaps("if ( itemName == 'A' || itemName == 'C' ) { inv.AddAnItem('NGP A'); }"),
  ).toThrow(/more than one name/u);
  expect(() => newGamePlusSwaps("if ( itemName == 'A' ) { SetIsQuestContainer( true ); }")).toThrow(
    /adds no item/u,
  );
  expect(() => newGamePlusSwaps("isSwap = itemName == 'A';")).toThrow(/outside an if/u);
});

test("a script function's body and the names it passes to a call", () => {
  const source =
    "function A()\n{\n\tif (x) { B('one', true); }\n\tB( 'two' );\n}\nfunction C() { B('three'); }";
  const body = functionBody(source, "A");
  expect(calledWith(body ?? "", "B")).toEqual(["one", "two"]);
  expect(functionBody(source, "D")).toBeUndefined();
});

test("an inventory a template states itself replaces the one of a template it includes, not of one it refers to", () => {
  const base = "fixtures/containers/base_box.w2ent";
  const own = "fixtures/containers/own_box.w2ent";
  const unlootable = "fixtures/containers/unlootable_box.w2ent";
  const stash = "fixtures/containers/stash.w2ent";
  const inventory = (item: string, lootable: boolean, includes: ReadonlyArray<string> = []) =>
    inventoryTemplate("W3Container", [{ item, lootable }], undefined, [], includes);
  const game = gameWith({
    [base]: inventoryTemplate("W3Container", [{ item: "Fixture Sword", lootable: true }]),
    [own]: inventory("Fixture Armor", true, [base]),
    // Its own inventory holds only an unlootable item, which replaces the include's all the same.
    [unlootable]: inventory("Fixture Coin", false, [base]),
    // Refers to the base as a clue stash does its loot entity: both inventories stay.
    [stash]: inventoryTemplate(
      "W3ClueStash",
      [{ item: "Fixture Armor", lootable: true }],
      undefined,
      [],
      [],
      { lootEntityTemplate: base },
    ),
  });
  const read = createTemplateLootReader(game, (entry) => entry.lootable);
  expect(read(own)?.params.map(({ name }) => name)).toEqual([fixedTableId(own)]);
  expect(read(unlootable)?.params.map(({ name }) => name)).toEqual([]);
  expect(read(stash)?.params.map(({ name }) => name)).toEqual([
    fixedTableId(stash),
    fixedTableId(base),
  ]);
});
