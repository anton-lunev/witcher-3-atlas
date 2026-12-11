import { Schema } from "effect";
import { expect, test } from "vitest";
import { Feature, type MonsterSpawn, MonstersFile } from "../../src/data/schema.ts";
import { readLayer } from "../../tools/extract/layers.ts";
import {
  type JoinTemplate,
  type MonsterJoin,
  createMonsterCollector,
  encounterDrafts,
  entryRegions,
  mapWorldDir,
  resolveSpawns,
} from "../../tools/extract/monsters.ts";
import { spawnTreesFor } from "../../tools/extract/spawn-tree.ts";
import { u32 } from "../../tools/fixtures/encode.ts";
import {
  type FixtureChunk,
  type FixtureProperty,
  type FixtureValue,
  prop,
  vector,
  writeResource,
} from "../../tools/fixtures/write-resource.ts";
import { gameWith } from "./helpers.ts";

// An invented layer: wolves of two templates and a bandit at night (A), a disabled encounter of the
// same tag that spawns a bat through an included tree (B), a bandit camp (C), drowners (D), and
// four nests: one linked by `idTag` GUID, one by tag, two linking nothing; and an encounter whose
// joined definition no entry names (E).
const LAYER = "levels/fixture_land/living_world/fixture_monsters.w2l";
// The same layer in a winter copy of the world, as White Orchard's epilogue repeats the village.
const WINTER_LAYER = "levels/fixture_land_winter/living_world/fixture_monsters.w2l";
const TREE = "fixtures/monsters/fixture_bats.spawntree";
const WOLF = "fixtures/monsters/wolf_lvl1.w2ent";
const WOLF_BIG = "fixtures/monsters/wolf_lvl2.w2ent";
const BAT = "fixtures/monsters/bat.w2ent";
const DROWNER = "fixtures/monsters/drowner.w2ent";
const BANDIT = "fixtures/humans/bandit.w2ent";
const NEST = "fixtures/monsters/nest.w2ent";
const GUID_A = "A1000000-00000000-00000000-00000001";
const GUID_NOWHERE = "A1000000-00000000-00000000-000000FF";

const JOINS: ReadonlyMap<string, MonsterJoin> = new Map([
  [WOLF, { entry: "WOLF-GUID", level: 5 }],
  [WOLF_BIG, { entry: "WOLF-GUID", level: 7 }],
  [BAT, { entry: "BAT-GUID", level: 30 }],
  [DROWNER, { entry: "DROWNER-GUID", level: 12 }],
]);
const join: JoinTemplate = (template) => JOINS.get(template);

const guidBytes = (guid: string): Array<number> =>
  guid.split("-").flatMap((part) => u32(Number.parseInt(part, 16)));
const struct = (properties: ReadonlyArray<FixtureProperty>): FixtureValue => ({
  struct: properties,
});
const handles = (indices: ReadonlyArray<number>): FixtureValue =>
  indices.map((chunk) => ({ chunk }));
const at = (x: number, y: number) => ({ transform: { position: { x, y, z: 0 } } });
const gameTime = (seconds: number): FixtureValue => struct([prop("m_seconds", "Int32", seconds)]);

const definition = (
  parent: number,
  name: string,
  template: number,
  limit?: number,
): FixtureChunk => ({
  className: "CEncounterCreatureDefinition",
  parent,
  properties: [
    prop("definitionName", "CName", name),
    prop("entityTemplate", "soft:CEntityTemplate", { import: template }),
    ...(limit === undefined ? [] : [prop("totalSpawnLimit", "Uint32", limit)]),
  ],
});
const entry = (parent: number, name: string): FixtureChunk => ({
  className: "CCreatureEntry",
  parent,
  properties: [prop("creatureDefinition", "CName", name)],
});
const encounter = (
  properties: ReadonlyArray<FixtureProperty>,
  root: number,
  definitions: ReadonlyArray<number>,
): FixtureChunk => ({
  className: "CEncounter",
  parent: 0,
  properties: [
    ...properties,
    prop("spawnTree", "ptr:ISpawnTreeBaseNode", { chunk: root }),
    prop("creatureDefinition", "array:2,0,ptr:CEncounterCreatureDefinition", handles(definitions)),
  ],
});
const area = (parent: number, width: number, depth: number): FixtureChunk => ({
  className: "CTriggerAreaComponent",
  parent,
  properties: [
    prop("boundingBox", "Box", {
      struct: [
        prop("Min", "Vector", vector(0, 0, -5)),
        prop("Max", "Vector", vector(width, depth, 5)),
      ],
    }),
  ],
});
const nest = (x: number, link: ReadonlyArray<FixtureProperty>): FixtureChunk => ({
  className: "CMonsterNestEntity",
  parent: 0,
  properties: [
    prop("transform", "EngineTransform", at(x, 0)),
    prop("template", "handle:CEntityTemplate", { import: 6 }),
    ...link,
  ],
});

// Imports: 0 wolf, 1 big wolf, 2 bandit, 3 the bat tree, 4 drowner, 5 bat (unused here), 6 nest.
const layer = writeResource({
  imports: [
    { path: WOLF, className: "CEntityTemplate", flags: 0 },
    { path: WOLF_BIG, className: "CEntityTemplate", flags: 0 },
    { path: BANDIT, className: "CEntityTemplate", flags: 0 },
    { path: TREE, className: "CSpawnTree", flags: 0 },
    { path: DROWNER, className: "CEntityTemplate", flags: 0 },
    { path: BAT, className: "CEntityTemplate", flags: 0 },
    { path: NEST, className: "CEntityTemplate", flags: 0 },
  ],
  chunks: [
    /* 0 */ { className: "CLayer", properties: [] },
    /* 1 */ encounter(
      [
        prop("tags", "TagList", ["fixture_wolves"]),
        prop("transform", "EngineTransform", at(100, 0)),
        prop("idTag", "IdTag", { raw: Uint8Array.from([0, ...guidBytes(GUID_A)]) }),
      ],
      5,
      [2, 3, 4],
    ),
    /* 2 */ definition(1, "wolf", 0, 3),
    /* 3 */ definition(1, "wolf_big", 1, 2),
    /* 4 */ definition(1, "bandit", 2),
    /* 5 */ {
      className: "CSpawnTreeTimetableEntry",
      parent: 1,
      properties: [
        prop("entries", "array:2,0,ptr:ISpawnTreeBaseNode", handles([6, 7, 8])),
        prop("begin", "GameTime", gameTime(75600)),
        prop("end", "GameTime", gameTime(18000)),
      ],
    },
    /* 6 */ entry(5, "wolf"),
    /* 7 */ entry(5, "wolf_big"),
    /* 8 */ entry(5, "bandit"),
    /* 9 */ area(1, 60, 80),
    /* 10 */ encounter(
      [
        prop("tags", "TagList", ["fixture_wolves"]),
        prop("transform", "EngineTransform", at(300, 0)),
        prop("enabled", "Bool", false),
      ],
      11,
      [],
    ),
    /* 11 */ {
      className: "CSpawnTreeIncludeTreeNode",
      parent: 10,
      properties: [prop("spawnTree", "handle:CSpawnTree", { import: 3 })],
    },
    /* 12 */ encounter(
      [
        prop("guid", "CGUID", "C0000000-00000000-00000000-00000001"),
        prop("transform", "EngineTransform", at(200, 0)),
      ],
      14,
      [13],
    ),
    /* 13 */ definition(12, "bandit", 2),
    /* 14 */ entry(12, "bandit"),
    /* 15 */ encounter(
      [
        prop("tags", "TagList", ["fixture_drowners"]),
        prop("transform", "EngineTransform", at(500, 0)),
      ],
      17,
      [16],
    ),
    /* 16 */ definition(15, "drowner", 4),
    /* 17 */ entry(15, "drowner"),
    /* 18 */ nest(100.2, [
      prop("linkedEncounterHandle", "EntityHandle", {
        raw: Uint8Array.from([2, 0, ...guidBytes(GUID_A)]),
      }),
    ]),
    /* 19 */ nest(500, [prop("linkedEncounterTag", "CName", "fixture_drowners")]),
    /* 20 */ nest(700, [prop("linkedEncounterTag", "CName", "fixture_nobody")]),
    /* 21 */ nest(900, [
      prop("linkedEncounterHandle", "EntityHandle", {
        raw: Uint8Array.from([2, 0, ...guidBytes(GUID_NOWHERE)]),
      }),
    ]),
    /* 22 */ encounter(
      [
        prop("tags", "TagList", ["fixture_unnamed"]),
        prop("transform", "EngineTransform", at(1100, 0)),
      ],
      24,
      [23],
    ),
    /* 23 */ definition(22, "drowner", 4),
    // An entry that stores no definition name.
    /* 24 */ { className: "CCreatureEntry", parent: 22, properties: [] },
  ],
});

const tree = writeResource({
  imports: [{ path: BAT, className: "CEntityTemplate", flags: 0 }],
  chunks: [
    {
      className: "CSpawnTree",
      properties: [
        prop("rootNode", "ptr:ISpawnTreeBaseNode", { chunk: 1 }),
        prop("creatureDefinition", "array:2,0,ptr:CEncounterCreatureDefinition", handles([2])),
      ],
    },
    entry(0, "bat"),
    definition(0, "bat", 0),
  ],
});

const game = gameWith({ [LAYER]: layer, [WINTER_LAYER]: layer, [TREE]: tree });
const collector = createMonsterCollector(
  game,
  join,
  spawnTreesFor(game, (t) => join(t) !== undefined),
  [],
);
const resource = game.list(".w2l").find(({ entry: { path } }) => path === LAYER);
if (resource === undefined) throw new Error("no fixture layer");
collector.visitor(readLayer(game, resource), resource);

const pin = (sourceTag: string, x: number): Feature =>
  Schema.decodeSync(Feature)({
    id: `fixture-land/MonsterNest/${sourceTag}`,
    sourceTag,
    kind: "MonsterNest",
    pinType: "MonsterNest",
    position: { x, y: 0, z: 0 },
    expansion: "base",
    source: { bundle: "b", depotPath: "p", recordIndex: 0, contentHash: "" },
  });
// Nest 21 links nothing; the pin at 700 stands on nest 20, whose tag no encounter carries.
const pins = [pin("wolf_nest", 100), pin("drowner_nest", 500.5), pin("lost_nest", 700)];
const drafts = encounterDrafts(collector.encounters(), collector.nests(), pins);
const { spawns, collisions } = resolveSpawns(
  "fixture-land" as never,
  drafts.drafts,
  join,
  (position) => (position.x === 500 ? ("fixture-land/cellar/0" as never) : undefined),
);
const byId = new Map<string, MonsterSpawn>(spawns.map((spawn) => [spawn.id, spawn]));

test("every encounter is counted; only those with a joined creature become spawns", () => {
  expect(collector.found()).toBe(5);
  expect(spawns.map((spawn) => spawn.id)).toEqual([
    "fixture-land/Encounter/fixture_drowners",
    "fixture-land/Encounter/fixture_unnamed",
    "fixture-land/Encounter/fixture_wolves~1",
    "fixture-land/Encounter/fixture_wolves~2",
  ]);
  expect(() =>
    Schema.encodeSync(MonstersFile)({ region: "fixture-land" as never, spawns }),
  ).not.toThrow();
});

test("a monster and a human definition give one spawn whose entry spans its templates' levels and limits", () => {
  expect(byId.get("fixture-land/Encounter/fixture_wolves~1")).toMatchObject({
    position: { x: 100, y: 0, z: 0 },
    entries: [{ entry: "WOLF-GUID", level: 5, levelMax: 7, limit: 5 }],
    availability: "new-game",
    expansion: "base",
    source: { _tag: "Encounter", bundle: "world.bundle", depotPath: LAYER, chunk: 1 },
  });
});

test("a night slot is a TimeSlot, and the trigger area's diagonal is rounded to 10 m", () => {
  const wolves = byId.get("fixture-land/Encounter/fixture_wolves~1");
  expect(wolves?.conditions).toEqual([{ _tag: "TimeSlot", begin: 75600, end: 18000 }]);
  expect(wolves?.across).toBe(100);
});

test("an included tree's definition joins, and a disabled encounter waits for the story", () => {
  expect(byId.get("fixture-land/Encounter/fixture_wolves~2")).toMatchObject({
    entries: [{ entry: "BAT-GUID", level: 30 }],
    conditions: [{ _tag: "DisabledEncounter" }],
    availability: "story",
    across: 0,
    source: { chunk: 10 },
  });
});

test("two spawns with one tag are numbered in source order and reported", () => {
  expect(collisions).toEqual([
    {
      kind: "Encounter",
      tag: "fixture_wolves",
      ids: ["fixture-land/Encounter/fixture_wolves~1", "fixture-land/Encounter/fixture_wolves~2"],
    },
  ]);
});

test("a nest links its spawn by idTag GUID or by tag, through the nest pin under it", () => {
  expect(byId.get("fixture-land/Encounter/fixture_wolves~1")?.nest).toBe(
    "fixture-land/MonsterNest/wolf_nest",
  );
  expect(byId.get("fixture-land/Encounter/fixture_drowners")).toMatchObject({
    nest: "fixture-land/MonsterNest/drowner_nest",
    floorId: "fixture-land/cellar/0",
  });
  expect(byId.get("fixture-land/Encounter/fixture_wolves~2")?.nest).toBeUndefined();
  expect(drafts.nests).toEqual({ linked: 2, noSpawn: 2, noPin: 0 });
});

test("a joined definition no entry names still makes a spawn, with the encounter's conditions alone", () => {
  expect(byId.get("fixture-land/Encounter/fixture_unnamed")).toMatchObject({
    entries: [{ entry: "DROWNER-GUID", level: 12 }],
    conditions: [],
    availability: "new-game",
  });
});

test("an entry's spawns are counted per region for the bestiary", () => {
  const regions = entryRegions([
    { region: "fixture-land" as never, spawns },
    { region: "far-land" as never, spawns: spawns.slice(0, 1) },
  ]);
  expect(regions.get("WOLF-GUID")).toEqual([{ region: "fixture-land", spawns: 1 }]);
  expect(regions.get("DROWNER-GUID")).toEqual([
    { region: "fixture-land", spawns: 2 },
    { region: "far-land", spawns: 1 },
  ]);
});

test("an encounter in another world of the region than the map's makes no spawn", () => {
  const trees = spawnTreesFor(game, (template) => join(template) !== undefined);
  const mapOnly = createMonsterCollector(game, join, trees, [], "fixture_land");
  for (const each of game.list(".w2l")) mapOnly.visitor(readLayer(game, each), each);
  expect(mapOnly.found()).toBe(10);
  expect(mapOnly.otherWorld()).toBe(5);
  expect(mapOnly.encounters().every(({ source }) => source.depotPath === LAYER)).toBe(true);
  expect(mapOnly.encounters()).toHaveLength(collector.encounters().length);
});

test("the map's world is the region's first area's, in the game's area order", () => {
  const area = (areaType: number, worldPath: string) => ({
    areaType,
    areaName: `AN_${areaType}`,
    worldPath,
    nameKey: undefined,
    flashAreaName: undefined,
    source: "game/world.w2am",
    worldFound: true,
  });
  const areas = [
    area(4, "levels/fixture_land/fixture_land.w2w"),
    area(7, "levels/the_spiral/spiral.w2w"),
    area(8, "levels/fixture_land_winter/fixture_land.w2w"),
  ];
  expect(mapWorldDir(areas, { gameWorld: "fixture_land" })).toBe("fixture_land");
  expect(mapWorldDir(areas, { gameWorld: "spiral" })).toBe("the_spiral");
  expect(mapWorldDir(areas, { gameWorld: "elsewhere" })).toBeUndefined();
});
