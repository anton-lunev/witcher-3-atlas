import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  BestiaryFile,
  ContainersFile,
  ItemDetailsFile,
  FeaturesFile,
  LootFile,
  MonstersFile,
  QuestIndex,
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

test("a pinned container holds what its always-taken tables always give and may hold the rest", () => {
  const pinnedLoot = Schema.decodeUnknownSync(LootFile)({
    files: [layer],
    items: [item("coin", "102"), item("ring", "201"), item("pearl", "202"), item("dust", "203")],
    tables: [
      {
        id: "always",
        rolls: { min: 2, max: 2 },
        entries: [guaranteed("coin"), guaranteed("ring")],
        source: 0,
      },
      {
        id: "sometimes",
        rolls: { min: 1, max: 1 },
        entries: [guaranteed("pearl"), { ...guaranteed("dust"), quantity: { min: 0, max: 0 } }],
        source: 0,
      },
    ],
  });
  const featured = Schema.decodeSync(ContainersFile)({
    region: "fixture-land",
    layers: [layer],
    templates: [
      {
        path: "stash.w2ent",
        params: [
          { tables: [{ table: "always" }], alwaysPresent: true },
          { tables: [{ table: "sometimes" }], alwaysPresent: false },
        ],
        pick: { min: 1, max: 1 },
      },
    ],
    floors: [],
    containers: [
      {
        id: "fixture-land/container/stash",
        className: "W3Stash",
        kind: "chest",
        position: { x: 0, y: 0, z: 0 },
        template: 0,
        notable: [
          { _tag: "PinnedByGame", featureId: "fixture-land/PlayerStash/stash", distance: 0 },
        ],
        pins: ["fixture-land/PlayerStash/stash"],
        source: { layer: 0, chunk: 0 },
      },
    ],
  });
  const file = searchIndex({
    regions: [
      { id: FIXTURE_LAND, features: [], merchants: { ...merchants, merchants: [] }, featured },
    ],
    loot: pinnedLoot,
  });
  const byName = new Map<string, SearchFile["items"][number]>(
    file.items.map((each) => [each.nameStringId, each]),
  );
  const stash = file.spots.findIndex((spot) => spot.sel === "fixture-land/PlayerStash/stash");
  // Every entry of the always-present table is drawn at two rolls; the other param is one pick in two.
  expect(byName.get("102")).toMatchObject({ found: [stash] });
  expect(byName.get("201")).toMatchObject({ found: [stash] });
  expect(byName.get("202")).toMatchObject({ found: [], mayHold: [stash] });
  // An entry that gives none is no place at all.
  expect(byName.has("203")).toBe(false);
});

test("a merchant's stock entry that gives none is no sale", () => {
  const stockLoot = Schema.decodeUnknownSync(LootFile)({
    files: [layer],
    items: [item("sword_diagram", "100"), item("coin", "102")],
    tables: [
      {
        id: "_store__fixture_trader",
        rolls: { min: 1, max: 1 },
        entries: [
          guaranteed("sword_diagram"),
          { ...guaranteed("coin"), quantity: { min: 0, max: 0 } },
        ],
        source: 0,
      },
    ],
  });
  const file = searchIndex({
    regions: [{ id: FIXTURE_LAND, features: [], merchants }],
    loot: stockLoot,
  });
  expect(file.items.map((each) => each.nameStringId)).toEqual(["100"]);
});

test("a quest with no start on the map is placed by its first objective with a point", () => {
  const evidence = { join: "layer-entity", bundle: "b", depotPath: "p", index: 0 };
  const point = (x: number) => ({
    _tag: "Point",
    tag: "t",
    position: { x, y: 0, z: 0 },
    evidence,
  });
  const quest = (id: string, objectives: ReadonlyArray<object>, starts: ReadonlyArray<object>) => ({
    id,
    type: "secondary",
    titleStringId: "300",
    expansion: "base",
    journal: { bundle: "b", depotPath: `${id}.journal` },
    starts,
    objectives,
  });
  const objective = (
    id: string,
    order: number,
    locations: ReadonlyArray<object>,
    playOrder?: number,
  ) => ({
    id,
    order,
    stage: 0,
    textStringId: "301",
    locations,
    ...(playOrder === undefined ? {} : { playOrder }),
  });
  const features = Schema.decodeUnknownSync(FeaturesFile)({
    region: "fixture-land",
    features: ["west", "east"].map((name, at) => ({
      id: `fixture-land/RoadSign/${name}`,
      sourceTag: name,
      kind: "RoadSign",
      pinType: "RoadSign",
      position: { x: at * 1000, y: 0, z: 0 },
      nameStringId: String(400 + at),
      expansion: "base",
      source: { bundle: "b", depotPath: "p", recordIndex: 0, contentHash: "" },
    })),
  }).features;
  const quests = Schema.decodeUnknownSync(QuestIndex)({
    region: "fixture-land",
    quests: [
      // No start: the objective that plays first, near the east signpost, though it is listed second.
      quest(
        "no-start",
        [
          objective("a", 0, [point(10)], 1),
          objective("b", 1, [], 0),
          objective("c", 2, [point(990)], 0),
        ],
        [],
      ),
      // A start with a point wins over any objective.
      quest(
        "started",
        [objective("a", 0, [point(990)])],
        [
          {
            marker: "notice-board",
            graph: { bundle: "b", depotPath: "g", index: 0 },
            location: point(5),
          },
        ],
      ),
      quest("nowhere", [objective("a", 0, [])], []),
    ],
  });
  const file = searchIndex({
    regions: [{ id: FIXTURE_LAND, features, quests }],
  });
  expect(file.quests.map(({ id, near }) => [id, near])).toEqual([
    ["no-start", "401"],
    ["started", "400"],
    ["nowhere", undefined],
  ]);
});

test("each named bestiary entry is one monster row counting the spawns of each region", () => {
  const WOLF_ID = "BE570000-00000000-00000000-00000001";
  const BAT_ID = "BE570000-00000000-00000000-00000002";
  const NAMELESS_ID = "BE570000-00000000-00000000-00000003";
  const entry = (id: string, nameStringId?: string, icon?: string) => ({
    id,
    tag: id,
    ...(nameStringId === undefined ? {} : { nameStringId }),
    ...(icon === undefined ? {} : { icon }),
    weaknesses: [],
    descriptions: [],
    drops: [],
    quests: [],
    expansion: "base",
    regions: [],
    source: { ...layer, recordIndex: 0 },
  });
  const bestiary = Schema.decodeUnknownSync(BestiaryFile)({
    families: [],
    entries: [
      entry(WOLF_ID, "300", "data/bestiary/wolf.0000000000000000.webp"),
      entry(BAT_ID, "301"),
      entry(NAMELESS_ID),
    ],
    quests: [],
  });
  const spawn = (id: string, entries: ReadonlyArray<string>) => ({
    id,
    position: { x: 0, y: 0, z: 0 },
    across: 100,
    entries: entries.map((each) => ({ entry: each })),
    conditions: [],
    availability: "new-game",
    expansion: "base",
    source: { _tag: "Encounter", bundle: "b", depotPath: "p", chunk: 1 },
  });
  const monsters = (region: string, spawns: ReadonlyArray<unknown>) =>
    Schema.decodeUnknownSync(MonstersFile)({ region, spawns });
  const file = searchIndex({
    regions: [
      {
        id: FIXTURE_LAND,
        features: [],
        monsters: monsters("fixture-land", [
          spawn("fixture-land/Encounter/a", [WOLF_ID, NAMELESS_ID]),
          spawn("fixture-land/Encounter/b", [WOLF_ID]),
        ]),
      },
      { id: Schema.decodeSync(RegionId)("other-land"), features: [] },
      {
        id: Schema.decodeSync(RegionId)("far-land"),
        features: [],
        monsters: monsters("far-land", [spawn("far-land/Encounter/c", [WOLF_ID])]),
      },
    ],
    bestiary,
  });
  expect(file.monsters).toEqual([
    {
      entry: WOLF_ID,
      nameStringId: "300",
      icon: "data/bestiary/wolf.0000000000000000.webp",
      spawns: [
        { region: 0, count: 2 },
        { region: 2, count: 1 },
      ],
    },
    { entry: BAT_ID, nameStringId: "301", spawns: [] },
    { entry: NAMELESS_ID, spawns: [{ region: 0, count: 1 }] },
  ]);
  expect(() => Schema.decodeSync(SearchFile)(file)).not.toThrow();
  expect(searchIndex({ regions: [] }).monsters).toBeUndefined();
});
