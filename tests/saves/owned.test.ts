import { Schema } from "effect";
import { describe, expect, test } from "vitest";
import { ItemId, SaveSnapshot, StringId, StringsFile } from "../../src/data/schema.ts";
import { characterGroups } from "../../src/saves/character.ts";
import { isOwned, ownedItemsOf, ownedNamesOf, shownSaveOf } from "../../src/saves/owned.ts";
import type { SaveSource } from "../../src/saves/progress.ts";
import type { TipItem } from "../../src/ui/ItemList.tsx";

const id = Schema.decodeSync(ItemId);
const name = Schema.decodeSync(StringId);
const snapshotWith = (inventory: unknown) =>
  Schema.decodeUnknownSync(SaveSnapshot)({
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
    ...(inventory === undefined ? {} : { inventory }),
  });

describe("ownedItemsOf", () => {
  const owned = ownedItemsOf(
    snapshotWith({
      items: [
        { item: "sword", quantity: 1 },
        { item: "coin", quantity: 5 },
        { item: "coin", quantity: 3 },
      ],
      equipped: [{ slot: "steelSword", item: "sword" }],
      stash: [{ item: "root", quantity: 4 }],
    }),
  );

  test("two rows of one name add up", () => {
    expect(owned.get(id("coin"))).toEqual({ carried: 8, stash: 0, equipped: false });
  });

  test("an equipped item is also carried", () => {
    expect(owned.get(id("sword"))).toEqual({ carried: 1, stash: 0, equipped: true });
  });

  test("a stash item is not carried", () => {
    expect(owned.get(id("root"))).toEqual({ carried: 0, stash: 4, equipped: false });
    expect(isOwned(owned.get(id("root")))).toBe(true);
    expect(isOwned(owned.get(id("moss")))).toBe(false);
  });

  test("a snapshot without an inventory owns nothing", () => {
    expect(ownedItemsOf(snapshotWith(undefined)).size).toBe(0);
    expect(ownedItemsOf(undefined).size).toBe(0);
  });

  test("items of one name string add up under it", () => {
    const names = ownedNamesOf(owned, (item) =>
      item === id("sword") || item === id("coin") ? name("1") : undefined,
    );
    expect(names.get(name("1"))).toEqual({ carried: 9, stash: 0, equipped: true });
    expect(names.size).toBe(1);
  });
});

test("Manual marks only shows no save", () => {
  const source = { syncedAt: 1 } as unknown as SaveSource;
  expect(shownSaveOf(source, { mode: "manual" })).toBeUndefined();
  expect(shownSaveOf(source, { mode: "latest" })).toBe(source);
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
