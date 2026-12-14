import { Schema } from "effect";
import { expect, test } from "vitest";
import { ItemId, SaveSnapshot, StringId, StringsFile } from "../../src/data/schema.ts";
import { characterGroups } from "../../src/saves/character.ts";
import { decodeSave } from "../../src/saves/decode.ts";
import { isOwned, ownedItemsOf, ownedNamesOf } from "../../src/saves/owned.ts";
import type { TipItem } from "../../src/ui/ItemList.tsx";
import { FIXTURE_SAVE, writeSave } from "../../tools/fixtures/save.ts";

const id = Schema.decodeSync(ItemId);
const name = Schema.decodeSync(StringId);
const empty = Schema.decodeSync(SaveSnapshot)({
  saveVersion: 68,
  playthrough: "0123456789abcdef",
  world: "levels/fixture/fixture.w2w",
  player: { x: 0, y: 0, z: 0, yaw: 0 },
  known: [],
  discovered: [],
  disabled: [],
  journal: [],
  opened: [],
  gwent: [],
});

test("a missing save or a snapshot without inventory or learned recipes owns nothing", () => {
  expect(ownedItemsOf(empty).size).toBe(0);
  expect(ownedItemsOf(undefined).size).toBe(0);
});

test("learned formulas and diagrams count as owned without adding copies", () => {
  const result = decodeSave(
    writeSave({
      ...FIXTURE_SAVE,
      alchemyRecipes: ["Recipe for fixture tonic"],
      craftingSchematics: ["Fixture boots schematic"],
    }),
  );
  if (result._tag !== "Decoded") throw new Error(result._tag);
  const owned = ownedItemsOf(result.snapshot);
  for (const item of ["Recipe for fixture tonic", "Fixture boots schematic"]) {
    const learned = owned.get(id(item));
    expect(learned).toStrictEqual({ carried: 0, stash: 0, equipped: false, known: true });
    expect(isOwned(learned)).toBe(true);
  }
  expect(owned.get(id("Fixture herb"))).toStrictEqual({ carried: 7, stash: 2, equipped: false });
  expect(owned.get(id("Fixture armour"))).toStrictEqual({ carried: 1, stash: 0, equipped: true });
  expect(owned.has(id("Recipe for decoy"))).toBe(false);
  expect(owned.has(id("Horse schematic"))).toBe(false);
});

test("learning a recipe keeps its copies and carries through to a shared name", () => {
  const item = id("Recipe for fixture tonic");
  const inventory = {
    items: [
      { item, quantity: 2 },
      { item: id("other"), quantity: 1 },
    ],
    equipped: [],
    stash: [{ item, quantity: 1 }],
  };
  expect(ownedItemsOf({ ...empty, inventory }).get(item)?.known).toBeUndefined();
  const owned = ownedItemsOf({ ...empty, inventory, knownRecipes: [item] });
  expect(owned.get(item)).toStrictEqual({ carried: 2, stash: 1, equipped: false, known: true });
  const names = ownedNamesOf(owned, () => name("1"));
  expect(names.get(name("1"))).toStrictEqual({
    carried: 3,
    stash: 1,
    equipped: false,
    known: true,
  });
});

test("items sharing one name combine carried and stashed counts and keep their equipped mark", () => {
  const owned = ownedItemsOf({
    ...empty,
    inventory: {
      items: [
        { item: id("sword"), quantity: 1 },
        { item: id("coin"), quantity: 5 },
        { item: id("coin"), quantity: 3 },
      ],
      equipped: [{ slot: "steelSword", item: id("sword") }],
      stash: [
        { item: id("coin"), quantity: 4 },
        { item: id("unknown"), quantity: 1 },
      ],
    },
  });
  const names = ownedNamesOf(owned, (item) => (item === "unknown" ? undefined : name("1")));
  expect(names).toEqual(new Map([[name("1"), { carried: 9, stash: 4, equipped: true }]]));
});

test("character groups follow the Items tab's order, hide nameless items and keep unknown ones", () => {
  const strings = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { "1": "Zeal Sword", "2": "Axe Sword", "3": "Coin", "4": "Junk word" },
  });
  const items = new Map<ItemId, TipItem>([
    [id("zeal"), { nameStringId: name("1"), category: "steelsword" }],
    [id("axe"), { nameStringId: name("2"), category: "steelsword" }],
    [id("coin"), { nameStringId: name("3"), category: "misc" }],
    [id("scabbard"), { category: "misc" }],
    [id("rag"), { kindStringId: name("4"), category: "junk" }],
  ]);
  const groups = characterGroups(
    [
      { item: id("coin"), quantity: 2 },
      { item: id("zeal"), quantity: 1 },
      { item: id("axe"), quantity: 1 },
      { item: id("scabbard"), quantity: 1 },
      { item: id("rag"), quantity: 1 },
      { item: id("mystery"), quantity: 1 },
      { item: id("coin"), quantity: 1 },
    ],
    items,
    strings,
    (one, other) => one.localeCompare(other),
  );
  expect(
    groups.map(({ category, rows }) => [category, rows.map((row) => [row.name, row.quantity])]),
  ).toEqual([
    [
      "steelsword",
      [
        ["Axe Sword", 1],
        ["Zeal Sword", 1],
      ],
    ],
    ["junk", [["Junk word", 1]]],
    [
      "misc",
      [
        ["Coin", 3],
        ["mystery", 1],
      ],
    ],
  ]);
});
