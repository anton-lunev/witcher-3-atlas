import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { LootFile, StringId } from "../../src/data/schema.ts";
import { keyHash } from "../../tools/extract/locales.ts";
import {
  type LootEntryDraft,
  type LootTableDraft,
  buildLoot,
  guaranteedItems,
  oddsOf,
  kindStringId,
  readLootIndex,
} from "../../tools/extract/loot.ts";
import { gameWith, readJson, text, withStageContext } from "./helpers.ts";

const xml = (body: string): Uint8Array =>
  text(
    `﻿<?xml version="1.0" encoding="UTF-8"?>\r\n<redxml><definitions>${body}</definitions></redxml>\r\n`,
  );

const BASE = xml(`
  <loot_definitions>
    <loot name="chest" quantity_min="2" quantity_max="2">
      <loot_entry name="Sword" quantity_min="1" quantity_max="1" chance="100" />
      <loot_entry name="Ghost" chance="100" />
    </loot>
    <loot name="replaced"><loot_entry name="Bread" chance="5" /></loot>
  </loot_definitions>
  <items>
    <item name="Sword" category="steelsword" localisation_key_name="item_name_sword">
      <base_abilities><a>sword_stats</a><a>sword_extra</a></base_abilities>
    </item>
    <item name="Bread" category="edibles" localisation_key_name="item_name_bread"><tags>Edibles</tags></item>
    <item name="Unused" category="misc" localisation_key_name="item_name_unused" />
    <item name="Keyless" category="armor" localisation_key_name="" />
  </items>`);
const ABILITIES = xml(`
  <abilities>
    <ability name="sword_stats"><quality type="add" min="3" max="3" /></ability>
    <ability name="sword_extra"><quality type="add" min="4" max="5" /></ability>
  </abilities>`);
const ADD_ON = xml(`
  <loot_definitions>
    <loot name="replaced" chance="50"><loot_entry name="Map" chance="100" player_level_min="12" /></loot>
    <loot name="crate" player_level_max="100"><loot_entry name="Keyless" chance="100" player_level_max="99" /></loot>
  </loot_definitions>
  <items>
    <item name="Map" category="misc" localisation_key_name="item_name_map"><tags>Quest, ReadableItem</tags></item>
  </items>`);
const SHOP = xml(`
  <loot_definitions>
    <loot name="_store__smith" quantity_min="20" quantity_max="20"><loot_entry name="Sword" chance="3" /></loot>
  </loot_definitions>`);

const game = gameWith({
  "gameplay/items/def_loot.xml": BASE,
  "gameplay/items/def_abilities.xml": ABILITIES,
  "gameplay/items/def_loot_shops.xml": SHOP,
  "gameplay/items_plus/def_loot.xml": xml(`
    <loot_definitions>
      <loot name="chest" quantity_min="1" quantity_max="2"><loot_entry name="Sword" chance="100" /></loot>
      <loot name="extra"><loot_entry name="Sword" /></loot>
    </loot_definitions>`),
  "gameplay/items_plus/def_new.xml": xml("<items />"),
  "gameplay/items_plus/def_abilities.xml": ABILITIES,
  "dlc/bob/data/gameplay/items/def_loot_bob.xml": ADD_ON,
});
const index = readLootIndex(game);

test("an ability redefined without tags loses the earlier oil tag", () => {
  const replacement = readLootIndex(
    gameWith({
      "gameplay/items/def_oil.xml": xml(
        '<abilities><ability name="bonus"><tags>OilBonus</tags></ability></abilities>',
      ),
      "dlc/bob/data/gameplay/items/def_bonus.xml": xml(
        '<abilities><ability name="bonus"><power min="2" /></ability></abilities>',
      ),
    }),
  );
  expect(replacement.abilityTags?.has("bonus")).toBe(false);
});

test("an add-on's definition of a table replaces the base game's, and a file holding only abilities is not a source", () => {
  expect([...index.tables.keys()].toSorted()).toEqual([
    "_store__smith",
    "chest",
    "crate",
    "replaced",
  ]);
  expect(index.tablesRead).toBe(5);
  expect(index.itemsRead).toBe(5);
  expect(index.files.map((file) => file.depotPath)).toEqual([
    "gameplay/items/def_loot.xml",
    "gameplay/items/def_loot_shops.xml",
    "dlc/bob/data/gameplay/items/def_loot_bob.xml",
  ]);
  const replaced = index.tables.get("replaced");
  expect(replaced?.file).toBe(2);
  expect(replaced?.chance).toBe(50);
  expect(replaced?.entries).toEqual([
    { item: "Map", quantity: { min: 1, max: 1 }, level: { min: 12, max: 0 }, chance: 100 },
  ]);
});

test("an item's quality is the highest minimum of its base abilities, and the Quest tag marks a quest item", () => {
  expect(index.items.get("Sword")).toMatchObject({ quality: 4, quest: false });
  expect(index.items.get("Bread")).toMatchObject({ quality: undefined, quest: false });
  expect(index.items.get("Map")).toMatchObject({ quest: true });
  expect(index.items.get("Keyless")?.nameKey).toBeUndefined();
});

test("each items_plus file that differs from its items twin is listed (C3)", () => {
  expect(index.plusDifferences).toEqual([
    {
      file: "gameplay/items_plus/def_loot.xml",
      reason: "tables changed: 1; tables added: 1; tables removed: 1; items removed: 4",
    },
    { file: "gameplay/items_plus/def_new.xml", reason: "no items twin" },
  ]);
});

const table = (
  entries: ReadonlyArray<number | undefined>,
  rolls: number,
  chance?: number,
): LootTableDraft => ({
  name: "t",
  file: 0,
  rolls: { min: rolls, max: rolls },
  level: { min: 0, max: 0 },
  chance,
  entries: entries.map((entryChance, at): LootEntryDraft => ({
    item: `item${at}`,
    quantity: { min: 1, max: 1 },
    level: { min: 0, max: 0 },
    chance: entryChance,
  })),
});

const oddsIn = (shape: LootTableDraft) => shape.entries.map((entry) => oddsOf(entry, shape));

test("odds: an entry of 100 in a table that draws every entry is Guaranteed; elsewhere it is Stated", () => {
  const certain = table([100, 100, 0.5], 3);
  expect(oddsIn(certain)).toEqual([
    { _tag: "Guaranteed" },
    { _tag: "Guaranteed" },
    { _tag: "Stated", value: 0.5 },
  ]);
  expect(guaranteedItems(certain)).toEqual(["item0", "item1"]);
  // Too few rolls for every entry, or a table chance below 100: the 100 is only stated.
  expect(oddsIn(table([100, 100], 1))).toEqual([
    { _tag: "Stated", value: 100 },
    { _tag: "Stated", value: 100 },
  ]);
  expect(oddsIn(table([100], 1, 50))).toEqual([{ _tag: "Stated", value: 100 }]);
});

test("odds: entries without a chance are Guaranteed when the table draws every entry, as a unique weapon's one-entry table does", () => {
  expect(oddsIn(table([undefined], 1))).toEqual([{ _tag: "Guaranteed" }]);
  expect(oddsIn(table([-1, undefined, -1], 3))).toEqual([
    { _tag: "Guaranteed" },
    { _tag: "Guaranteed" },
    { _tag: "Guaranteed" },
  ]);
  // Unstated and certain entries together, drawn in full.
  expect(oddsIn(table([undefined, 100], 2))).toEqual([
    { _tag: "Guaranteed" },
    { _tag: "Guaranteed" },
  ]);
});

test("odds: an all-unstated table with fewer rolls than entries is a Pool; an unstated entry beside stated ones is Unstated", () => {
  expect(oddsIn(table([undefined, -1], 1))).toEqual([{ _tag: "Pool" }, { _tag: "Pool" }]);
  // A table chance below 100 leaves even a full draw a pool.
  expect(oddsIn(table([undefined], 1, 50))).toEqual([{ _tag: "Pool" }]);
  expect(oddsIn(table([undefined, 1, 0.5], 3))).toEqual([
    { _tag: "Unstated" },
    { _tag: "Stated", value: 1 },
    { _tag: "Stated", value: 0.5 },
  ]);
  expect(oddsIn(table([undefined, 100], 1))).toEqual([
    { _tag: "Unstated" },
    { _tag: "Stated", value: 100 },
  ]);
});

test("the loot file holds every table and every named item, and names only the items of used tables", async () => {
  const keys = new Map([
    ["item_name_sword", "1001"],
    ["item_name_map", "1002"],
    ["item_category_armor", "1003"],
  ]);
  const { file, coverage } = await withStageContext({ useString: () => undefined }, (context) => {
    const stage = {
      ...context,
      // The names are marked only where the English table has their text.
      english: {
        version: 164 as const,
        languageKey: 0,
        strings: new Map([
          [1001, "Sword"],
          [1002, "Map"],
        ]),
        keys: new Map([
          [keyHash("item_name_sword"), 1001],
          [keyHash("item_name_map"), 1002],
        ]),
      },
      useKey: (key: string) => {
        const id = keys.get(key);
        return id === undefined ? undefined : Schema.decodeSync(StringId)(id);
      },
    };
    const written = buildLoot(stage, index, new Set(["chest", "crate", "_store__smith"]));
    return {
      file: Schema.decodeUnknownSync(LootFile)(readJson(join(context.dataDir, written.file))),
      coverage: context.coverage.build("0.0.0.1"),
    };
  });
  expect(file.tables.map((entry) => entry.id)).toEqual([
    "_store__smith",
    "chest",
    "crate",
    "replaced",
  ]);
  // Unused is in no table; Bread was only in the replaced base table.
  expect(file.items).toEqual([
    // Without a name text a shown item takes the game's word for its category.
    { id: "Keyless", kindStringId: "1003", category: "armor", quest: false },
    { id: "Map", category: "misc", quest: true },
    { id: "Sword", nameStringId: "1001", category: "steelsword", quality: 4, quest: false },
  ]);
  // A table chance of 50 leaves the entry's 100 only stated.
  expect(file.tables.find((entry) => entry.id === "replaced")).toMatchObject({
    chance: 50,
    entries: [{ item: "Map", minLevel: 12, odds: { _tag: "Stated", value: 100 } }],
    source: 2,
  });
  // The player's highest level, 100, does not limit; 99 does.
  const crate = file.tables.find((entry) => entry.id === "crate");
  expect(crate?.maxLevel).toBeUndefined();
  expect(crate?.entries.map((entry) => entry.maxLevel)).toEqual([99]);
  expect(coverage.unresolved.filter((row) => row.kind !== "items-plus")).toEqual([
    { kind: "item-name", reference: "Keyless", reason: "the item has no localisation_key_name" },
    { kind: "loot-item", reference: "Ghost", reason: "in no item file; named by 1 tables: chest" },
  ]);
  expect(coverage.sources).toEqual([
    {
      family: "items",
      found: 5,
      emitted: 3,
      skipped: [{ reason: "in no loot table", count: 2 }],
    },
    {
      family: "loot-tables",
      found: 5,
      emitted: 4,
      skipped: [{ reason: "defined again in a later file", count: 1 }],
    },
  ]);
});

test("an item's kind is the game's word for its category, which `other` and `misc` lack", () => {
  const asked: Array<string> = [];
  const context = {
    useKey: (key: string) => {
      asked.push(key);
      return Schema.decodeSync(StringId)("7");
    },
  };
  expect(kindStringId(context, "Crafting Schematic")).toBe("7");
  expect(asked).toEqual(["item_category_crafting_schematic"]);
  // The game's words for these two, "Currency" and "Other", name no kind.
  expect(kindStringId(context, "other")).toBeUndefined();
  expect(kindStringId(context, "misc")).toBeUndefined();
  expect(asked).toHaveLength(1);
});
