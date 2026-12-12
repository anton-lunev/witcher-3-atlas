import { Schema } from "effect";
import { expect, test } from "vitest";
import { ItemId, SaveSnapshot, StringId, StringsFile } from "../../src/data/schema.ts";
import { characterGroups } from "../../src/saves/character.ts";
import { ownedItemsOf, ownedNamesOf } from "../../src/saves/owned.ts";
import type { TipItem } from "../../src/ui/ItemList.tsx";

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

test("a missing save or inventory owns nothing", () => {
  expect(ownedItemsOf(empty).size).toBe(0);
  expect(ownedItemsOf(undefined).size).toBe(0);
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
