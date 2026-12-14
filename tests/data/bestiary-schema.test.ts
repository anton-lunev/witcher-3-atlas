import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  AtlasEntry,
  BestiaryId,
  BestiaryFile,
  LootGiver,
  MonstersFile,
  RegionManifest,
  SearchFile,
} from "../../src/data/schema.ts";

const WOLF = "A1B2C3D4-00000000-00000000-00000001";

const entry = {
  id: WOLF,
  tag: "FixtureWolf",
  nameStringId: "9001101",
  family: 0,
  icon: "data/bestiary/bestiary_fixture_wolf.0123456789abcdef.webp",
  picture: "data/bestiary/bestiary_fixture_wolf-picture.0123456789abcdef.webp",
  weaknesses: [
    { _tag: "Item", item: "Fixture Oil" },
    { _tag: "Sign", sign: "Igni", labelStringId: "9001190" },
    { _tag: "Sign", sign: "Aard" },
  ],
  descriptions: [
    { stringId: "9001110", guid: "A1B2C3D4-00000000-00000000-00000011" },
    { stringId: "9001111", guid: "A1B2C3D4-00000000-00000000-00000012" },
  ],
  drops: ["_monster__Fixture wolf"],
  quests: ["A0000000-00000000-00000000-00000002"],
  expansion: "base",
  regions: [{ region: "fixture-land", spawns: 2 }],
  source: {
    bundle: "startup.bundle",
    depotPath: "gameplay/journal/bestiary/fixture_wolf.journal",
    recordIndex: 1,
    contentHash: "0123456789abcdef",
  },
};

const bestiary = {
  families: [{ id: "FixtureType1", nameStringId: "9001100" }, { id: "FixtureType2" }],
  entries: [
    entry,
    {
      ...entry,
      id: "A1B2C3D4-00000000-00000000-00000002",
      tag: "FixtureLore",
      weaknesses: [],
      descriptions: [],
      drops: [],
      quests: [],
      regions: [],
    },
  ],
  quests: [{ id: "A0000000-00000000-00000000-00000002", titleStringId: "9000413" }],
};

const spawn = {
  id: "fixture-land/Encounter/fixture_wolves",
  position: { x: 120, y: -40, z: 3 },
  floorId: "fixture-land/cave.0001.t",
  across: 300,
  entries: [{ entry: WOLF, level: 5, levelMax: 7, limit: 4 }],
  conditions: [
    { _tag: "EncounterPhase", phase: "default", first: true },
    { _tag: "Fact", fact: "fixture_fact", operator: ">=", value: 1 },
    { _tag: "HiddenLayer", layer: "levels/fixture_land/hidden.w2l" },
    { _tag: "DisabledEncounter" },
    { _tag: "CreatureGroup", group: "fixture_group" },
    { _tag: "TimeSlot", begin: 75600, end: 18000 },
  ],
  availability: "story",
  nest: "fixture-land/MonsterNest/fixture_nest",
  expansion: "base",
  source: {
    _tag: "Encounter",
    bundle: "startup.bundle",
    depotPath: "levels/fixture_land/living_world/fixture_wilds/encounter.w2l",
    chunk: 1,
  },
};

const roundTrip = <S extends Schema.Codec<unknown, unknown>>(schema: S, value: unknown) =>
  Schema.encodeSync(schema)(Schema.decodeUnknownSync(schema)(value));

test("a bestiary file round-trips, with every weakness kind and a family-less entry", () => {
  expect(roundTrip(BestiaryFile, bestiary)).toEqual(bestiary);
  const { family: _, ...noFamily } = entry;
  const loose = { ...bestiary, entries: [noFamily] };
  expect(roundTrip(BestiaryFile, loose)).toEqual(loose);
});

test("an entry's family past the listed families fails", () => {
  expect(() =>
    Schema.decodeUnknownSync(BestiaryFile)({ ...bestiary, entries: [{ ...entry, family: 2 }] }),
  ).toThrow(/family 2 is past the 2 listed/);
});

test("a contract the file does not title fails", () => {
  expect(() => Schema.decodeUnknownSync(BestiaryFile)({ ...bestiary, quests: [] })).toThrow(
    /A0000000-00000000-00000000-00000002 is not in quests/,
  );
});

test("a sign the bestiary does not name fails", () => {
  expect(() =>
    Schema.decodeUnknownSync(BestiaryFile)({
      ...bestiary,
      entries: [{ ...entry, weaknesses: [{ _tag: "Sign", sign: "Heliotrop" }] }],
    }),
  ).toThrow(/sign/);
});

test("a monsters file round-trips, with every condition kind", () => {
  const file = { region: "fixture-land", spawns: [spawn] };
  expect(roundTrip(MonstersFile, file)).toEqual(file);
  const { floorId: _, nest: __, ...outdoor } = spawn;
  const plain = {
    region: "fixture-land",
    spawns: [{ ...outdoor, entries: [{ entry: WOLF }], conditions: [], availability: "new-game" }],
  };
  expect(roundTrip(MonstersFile, plain)).toEqual(plain);
});

test("a spawn without entries, or with a level range upside down, fails", () => {
  const file = (changes: object) => ({
    region: "fixture-land",
    spawns: [{ ...spawn, ...changes }],
  });
  expect(() => Schema.decodeUnknownSync(MonstersFile)(file({ entries: [] }))).toThrow(/entries/);
  expect(() =>
    Schema.decodeUnknownSync(MonstersFile)(
      file({ entries: [{ entry: WOLF, level: 7, levelMax: 5 }] }),
    ),
  ).toThrow(/levelMax needs a lower level/);
  expect(() =>
    Schema.decodeUnknownSync(MonstersFile)(file({ entries: [{ entry: WOLF, levelMax: 5 }] })),
  ).toThrow(/levelMax needs a lower level/);
});

test("an entry that respawns carries no limit", () => {
  const file = (entry: object) => ({
    region: "fixture-land",
    spawns: [{ ...spawn, entries: [{ entry: WOLF, ...entry }] }],
  });
  expect(roundTrip(MonstersFile, file({ respawns: true }))).toEqual(file({ respawns: true }));
  expect(() =>
    Schema.decodeUnknownSync(MonstersFile)(file({ respawns: true, limit: 103_389 })),
  ).toThrow(/respawns has no limit/);
});

const traits = {
  healthTypes: [
    { type: "Vitality", kinds: 41 },
    { type: "Essence", kinds: 6 },
  ],
  flies: true,
  regenerates: true,
  resistances: [
    { type: "Fire", min: -0.2, max: -0.2 },
    { type: "Force", min: 0, max: 0.322 },
    { type: "Poison", min: 1, max: 1 },
  ],
  immunities: ["Knockdown", "AxiiGuardMe"],
  oils: ["Beast Oil 1"],
  carries: ["Wyvern trophy"],
};

const spawnTraits = {
  entry: WOLF,
  level: 5,
  healthType: "Essence",
  flies: true,
  resistances: [
    { type: "Fire", value: -0.2 },
    { type: "Force", value: 0.028, valueMax: 0.042 },
    { type: "Poison", value: 0, valueMax: 1 },
    { type: "Frost", value: -0.1, valueMax: 0 },
  ],
  immunities: ["Burning"],
  carries: ["Wyvern mutagen"],
  drops: entry.drops,
  uncertainDrops: entry.drops,
};

test("an entry's and a spawn's traits round-trip", () => {
  const file = { ...bestiary, entries: [{ ...entry, ...traits }] };
  expect(roundTrip(BestiaryFile, file)).toEqual(file);
  const monsters = { region: "fixture-land", spawns: [{ ...spawn, entries: [spawnTraits] }] };
  expect(roundTrip(MonstersFile, monsters)).toEqual(monsters);
});

test("trait names may share a string, but each trait has at most one label", () => {
  const label = { effect: "Knockdown", nameStringId: "9001192" };
  const labels = {
    effects: [label, { ...label, effect: "HeavyKnockdown" }],
    health: [{ type: "Essence", nameStringId: "9001194" }],
  };
  const file = { ...bestiary, labels };
  expect(roundTrip(BestiaryFile, file)).toEqual(file);
  for (const key of ["effects", "health"] as const) {
    expect(() =>
      roundTrip(BestiaryFile, {
        ...file,
        labels: { ...labels, [key]: [...labels[key], labels[key][0]] },
      }),
    ).toThrow(/repeats/);
  }
});

test("a resistance above 100%, zero alone, a range upside down or a repeat fails", () => {
  const spawnWith = (changes: object) => ({
    region: "fixture-land",
    spawns: [{ ...spawn, entries: [{ ...spawnTraits, ...changes }] }],
  });
  const decodeSpawn = (changes: object) => () =>
    Schema.decodeUnknownSync(MonstersFile)(spawnWith(changes));
  expect(decodeSpawn({ resistances: [{ type: "Fire", value: 1.1 }] })).toThrow();
  expect(decodeSpawn({ resistances: [{ type: "Fire", value: 0, valueMax: 1.1 }] })).toThrow();
  expect(decodeSpawn({ resistances: [{ type: "Fire", value: 0, valueMax: -0.1 }] })).toThrow(
    /below valueMax/,
  );
  expect(decodeSpawn({ resistances: [{ type: "Fire", value: 0 }] })).toThrow(/nonzero/);
  expect(decodeSpawn({ resistances: [{ type: "Fire", value: 0.5, valueMax: 0.5 }] })).toThrow(
    /below valueMax/,
  );
  expect(
    decodeSpawn({
      resistances: [
        { type: "Fire", value: 0.5 },
        { type: "Fire", value: 0.6 },
      ],
    }),
  ).toThrow(/a resistance type repeats/);
  expect(decodeSpawn({ immunities: ["Burning", "Burning"] })).toThrow(/an effect repeats/);
  expect(decodeSpawn({ immunities: ["WellFed"] })).toThrow();
  expect(decodeSpawn({ healthType: "Mixed" })).toThrow();
  const entryWith = (changes: object) => () =>
    Schema.decodeUnknownSync(BestiaryFile)({ ...bestiary, entries: [{ ...entry, ...changes }] });
  expect(entryWith({ resistances: [{ type: "Fire", min: 0.5, max: 0.2 }] })).toThrow(/min ≤ max/);
  expect(entryWith({ resistances: [{ type: "Fire", min: 0, max: 0 }] })).toThrow(/not both 0/);
  expect(entryWith({ carries: ["Wyvern trophy", "Wyvern trophy"] })).toThrow(/an item repeats/);
  expect(entryWith({ flies: false })).toThrow();
});

test("a creature giver may name its bestiary entries", () => {
  const giver = { _tag: "Creature", name: "Fixture wolf", bestiary: [WOLF] };
  expect(roundTrip(LootGiver, giver)).toEqual(giver);
  const old = { _tag: "Creature", name: "Fixture wolf" };
  expect(roundTrip(LootGiver, old)).toEqual(old);
});

const search = {
  regions: ["fixture-land"],
  kinds: [],
  spots: [],
  quests: [],
  items: [],
  cards: [],
  random: [],
};

test("a search file's monster rows round-trip, and one past the regions fails", () => {
  const withMonsters = {
    ...search,
    monsters: [
      {
        entry: WOLF,
        nameStringId: "9001101",
        icon: "data/bestiary/bestiary_fixture_wolf.0123456789abcdef.webp",
        spawns: [{ region: 0, count: 2 }],
      },
      { entry: "A1B2C3D4-00000000-00000000-00000002", nameStringId: "9001102", spawns: [] },
    ],
  };
  expect(roundTrip(SearchFile, withMonsters)).toEqual(withMonsters);
  expect(roundTrip(SearchFile, search)).toEqual(search);
  expect(() =>
    Schema.decodeSync(SearchFile)({
      ...search,
      monsters: [{ entry: WOLF, nameStringId: "9001101", spawns: [{ region: 1, count: 2 }] }],
    }),
  ).toThrow(/region 1 is past the 1 listed/);
});

test("the atlas entry and a region manifest name the bestiary and monster files, or neither", () => {
  const atlas = {
    schemaVersion: 1,
    gameBuild: "5.0.1145604",
    regions: [],
    locales: [
      {
        tag: "en",
        table: "en",
        strings: "data/strings/en.0123456789abcdef.json",
        bestiaryStrings: "data/strings/bestiary-en.0123456789abcdef.json",
      },
    ],
    coverage: "data/coverage.0123456789abcdef.json",
    legend: "data/legend.0123456789abcdef.json",
    bestiary: "data/bestiary.0123456789abcdef.json",
  };
  expect(roundTrip(AtlasEntry, atlas)).toEqual(atlas);
  const { bestiary: _, ...older } = atlas;
  const before = { ...older, locales: [{ tag: "en", table: "en", strings: "s.json" }] };
  expect(roundTrip(AtlasEntry, before)).toEqual(before);

  const manifest = {
    id: "fixture-land",
    gameWorld: "fixture_land",
    bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    layers: [],
    controlPoints: [],
    files: { features: "features.json", monsters: "monsters.0123456789abcdef.json" },
  };
  expect(roundTrip(RegionManifest, manifest)).toEqual(manifest);
});

test("a bestiary id is a journal GUID, and another string is refused", () => {
  expect(Schema.decodeSync(BestiaryId)(WOLF)).toBe(WOLF);
  expect(() => Schema.decodeSync(BestiaryId)("WOLF")).toThrow();
  expect(() => Schema.decodeSync(BestiaryId)("a1b2c3d4-00000000-00000000-00000001")).toThrow();
});
