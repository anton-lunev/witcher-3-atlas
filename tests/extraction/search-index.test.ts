import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  ContainersFile,
  ItemDetailsFile,
  LootFile,
  RegionId,
  SearchFile,
} from "../../src/data/schema.ts";
import { searchIndex } from "../../tools/extract/search-index.ts";
import { merchants } from "../merchants/data.ts";

const FIXTURE_LAND = Schema.decodeSync(RegionId)("fixture-land");
const layer = { bundle: "fixture", depotPath: "fixture.xml", contentHash: "0000000000000000" };
const item = (id: string, nameStringId: string) => ({
  id,
  nameStringId,
  category: "misc",
  quest: false,
});
const guaranteed = (id: string) => ({
  item: id,
  quantity: { min: 1, max: 1 },
  odds: { _tag: "Guaranteed" },
});
// The trader sells the sword's diagram and the coin; the diagram crafts the sword, and a formula
// no one sells crafts an oil.
const loot = Schema.decodeUnknownSync(LootFile)({
  files: [layer],
  items: [
    item("sword_diagram", "100"),
    item("sword", "101"),
    item("coin", "102"),
    item("oil_formula", "103"),
  ],
  tables: [
    {
      id: "_store__fixture_trader",
      rolls: { min: 1, max: 1 },
      entries: [guaranteed("sword_diagram"), guaranteed("coin")],
      source: 0,
    },
  ],
});
const ref = (id: string, nameStringId: string) => ({ item: id, nameStringId, quantity: 1 });
const details = Schema.decodeSync(ItemDetailsFile)({
  items: [
    {
      id: "sword_diagram",
      stats: [],
      craft: {
        kind: "Schematic",
        crafted: {
          ...ref("sword", "101"),
          icon: "data/items/sword.0000000000000000.webp",
          facts: {
            category: "steelsword",
            level: 12,
            levelMax: 14,
            setTag: "GryphonSet",
            expansion: "blood-and-wine",
            stats: [],
          },
        },
        ingredients: [ref("coin", "102")],
      },
    },
    {
      id: "oil_formula",
      stats: [],
      craft: { kind: "Recipe", crafted: ref("oil", "104"), ingredients: [] },
    },
  ],
});

const index = (withDetails: boolean): SearchFile =>
  searchIndex({
    regions: [{ id: FIXTURE_LAND, features: [], merchants }],
    loot,
    ...(withDetails ? { details: [details] } : {}),
  });

test("a diagram with a place crafts its item, which needs no place of its own", () => {
  const file = index(true);
  const byName = new Map<string, { each: SearchFile["items"][number]; at: number }>(
    file.items.map((each, at) => [each.nameStringId, { each, at }]),
  );
  const diagram = byName.get("100");
  expect(diagram?.each.sold.length).toBeGreaterThan(0);
  // The sword is crafted only: a row of its own, with the crafted item's look.
  // Its facts are the craft's, and the diagram takes the crafted item's level and set.
  expect(byName.get("101")?.each).toEqual({
    nameStringId: "101",
    icon: "data/items/sword.0000000000000000.webp",
    category: "steelsword",
    level: 12,
    levelMax: 14,
    setTag: "GryphonSet",
    expansion: "blood-and-wine",
    sold: [],
    found: [],
    picked: [],
    crafted: [diagram?.at],
  });
  expect(diagram?.each).toMatchObject({ level: 12, levelMax: 14, setTag: "GryphonSet" });
  expect(diagram?.each.expansion).toBeUndefined();
  expect(file.itemLabels?.categories).toEqual([]);
  // A formula no one sells or holds gives no place, so its oil gets no row.
  expect(byName.has("104")).toBe(false);
  expect(byName.get("102")?.each.crafted).toBeUndefined();
  expect(() => Schema.decodeSync(SearchFile)(file)).not.toThrow();
});

test("without the tooltips nothing is crafted", () => {
  const file = index(false);
  expect(file.items.map((each) => each.nameStringId).toSorted()).toEqual(["100", "102"]);
  expect(file.items.every((each) => each.crafted === undefined)).toBe(true);
});

test("a container a nest pin owns may hold what its tables draw, apart from what it always holds", () => {
  const nestLoot = Schema.decodeUnknownSync(LootFile)({
    files: [layer],
    items: [item("essence", "200"), item("coin", "102")],
    tables: [
      {
        id: "Nest addon ingr",
        rolls: { min: 1, max: 1 },
        entries: [
          { item: "essence", quantity: { min: 1, max: 1 }, odds: { _tag: "Stated", value: 1 } },
          guaranteed("coin"),
        ],
        source: 0,
      },
    ],
  });
  const container = (id: string, notable: ReadonlyArray<object> | undefined, x: number) => ({
    id: `fixture-land/container/${id}`,
    className: "CMonsterNestEntity",
    kind: "other",
    position: { x, y: 0, z: 0 },
    template: 0,
    ...(notable === undefined ? {} : { notable }),
    ...(notable === undefined ? {} : { pins: [`fixture-land/MonsterNest/${id}`] }),
    source: { layer: 0, chunk: 0 },
  });
  const owned = {
    _tag: "PinnedByGame",
    featureId: "fixture-land/MonsterNest/nest",
    distance: 0,
  };
  const guaranteedCoin = {
    _tag: "GuaranteedTreasure",
    entries: [{ table: "Nest addon ingr", item: "coin" }],
  };
  const featured = Schema.decodeUnknownSync(ContainersFile)({
    region: "fixture-land",
    layers: [layer],
    templates: [
      {
        path: "nest.w2ent",
        params: [{ tables: [{ table: "Nest addon ingr" }], alwaysPresent: false }],
      },
    ],
    floors: [],
    containers: [
      container("nest", [owned, guaranteedCoin], 0),
      // A nest no pin owns is no place to look.
      container("loose", undefined, 50),
    ],
  });
  const file = searchIndex({
    regions: [
      { id: FIXTURE_LAND, features: [], merchants: { ...merchants, merchants: [] }, featured },
    ],
    loot: nestLoot,
  });
  const byName = new Map<string, SearchFile["items"][number]>(
    file.items.map((each) => [each.nameStringId, each]),
  );
  const nest = file.spots.findIndex((spot) => spot.sel === "fixture-land/MonsterNest/nest");
  expect(byName.get("200")).toMatchObject({ found: [], mayHold: [nest] });
  // The coin is always there, so the nest is a found spot and never a may-hold one.
  expect(byName.get("102")?.found).toEqual([nest]);
  expect(byName.get("102")?.mayHold).toBeUndefined();
  expect(() => Schema.decodeSync(SearchFile)(file)).not.toThrow();
});
