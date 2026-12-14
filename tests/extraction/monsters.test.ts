import { Schema } from "effect";
import { expect, test } from "vitest";
import { Feature, type MonsterSpawn, MonstersFile } from "../../src/data/schema.ts";
import { readLayer } from "../../tools/extract/layers.ts";
import { readCommunityMerchants } from "../../tools/extract/merchants.ts";
import {
  type JoinTemplate,
  type MonsterJoin,
  communityDrafts,
  createMonsterCollector,
  encounterDrafts,
  entryRegions,
  mapWorldDir,
  resolveSpawns,
} from "../../tools/extract/monsters.ts";
import type { TaggedPlace } from "../../tools/extract/quests.ts";
import { spawnTreesFor } from "../../tools/extract/spawn-tree.ts";
import { u32 } from "../../tools/fixtures/encode.ts";
import {
  type FixtureChunk,
  type FixtureProperty,
  type FixtureValue,
  optionalProp,
  prop,
  vector,
  writeResource,
} from "../../tools/fixtures/write-resource.ts";
import { gameWith } from "./helpers.ts";

// An invented layer: wolves of two templates and a bandit at night (A), a disabled encounter of the
// same tag that spawns a bat through an included tree (B), a bandit camp (C), drowners (D), and
// four nests: one linked by `idTag` GUID, one by tag, two linking nothing; and an encounter (E)
// whose wolf a node names and whose drowner no node names, so the entries sort by definition name.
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
const QUEST_TAG = "fixture_quest_drowners";

const JOINS: ReadonlyMap<string, MonsterJoin> = new Map<string, MonsterJoin>([
  [WOLF, { entry: "BE570000-00000000-00000000-00000001", level: 5 }],
  [WOLF_BIG, { entry: "BE570000-00000000-00000000-00000001", level: 7 }],
  [BAT, { entry: "BE570000-00000000-00000000-00000002", level: 30 }],
  // A contract monster: neutral to the player unless its spawn gives the tag a quest turns hostile.
  [
    DROWNER,
    {
      entry: "BE570000-00000000-00000000-00000003",
      level: undefined,
      levelWith: (_change, { tags }) => (tags.includes(QUEST_TAG) ? 12 : undefined),
    },
  ],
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
  tags?: ReadonlyArray<string>,
): FixtureChunk => ({
  className: "CEncounterCreatureDefinition",
  parent,
  properties: [
    prop("definitionName", "CName", name),
    prop("entityTemplate", "soft:CEntityTemplate", { import: template }),
    ...(limit === undefined ? [] : [prop("totalSpawnLimit", "Uint32", limit)]),
    ...optionalProp("tags", "TagList", tags),
  ],
});
const entry = (
  parent: number,
  name: string,
  initializers: ReadonlyArray<number> = [],
): FixtureChunk => ({
  className: "CCreatureEntry",
  parent,
  properties: [
    prop("creatureDefinition", "CName", name),
    ...(initializers.length === 0
      ? []
      : [prop("initializers", "array:2,0,ptr:ISpawnTreeInitializer", handles(initializers))]),
  ],
});
const attitudeInitializer = (parent: number, group: string): FixtureChunk => ({
  className: "CSpawnTreeInitializerAttitude",
  parent,
  properties: [prop("attitudeGroup", "CName", group)],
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
      [23, 25],
    ),
    /* 23 */ definition(22, "drowner", 4, undefined, [QUEST_TAG]),
    // The wolf entry names its definition. The drowner is never named, and one entry stores no name.
    /* 24 */ {
      className: "CSpawnTreeNode",
      parent: 22,
      properties: [prop("entries", "array:2,0,ptr:ISpawnTreeBaseNode", handles([26, 27]))],
    },
    /* 25 */ definition(22, "wolf", 0),
    /* 26 */ entry(24, "wolf", [28]),
    /* 27 */ { className: "CCreatureEntry", parent: 24, properties: [] },
    /* 28 */ attitudeInitializer(26, "fixture_tamed"),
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
    entries: [{ entry: "BE570000-00000000-00000000-00000001", level: 5, levelMax: 7, limit: 5 }],
    availability: "new-game",
    expansion: "base",
    source: { _tag: "Encounter", bundle: "world.bundle", depotPath: LAYER, chunk: 1 },
  });
});

test("a creature's limit of 1,000 or more makes the entry respawn without a limit", () => {
  // The Spiral's endregas store 34,463 each: 99,999 cut to the field's 16 bits.
  const wolves = drafts.drafts.find(({ tag }) => tag === "fixture_wolves")!;
  const entriesWith = (limits: ReadonlyArray<number>) =>
    resolveSpawns(
      "fixture-land" as never,
      [
        {
          ...wolves,
          creatures: wolves.creatures.map((each, i) => ({ ...each, limit: limits[i] })),
        },
      ],
      join,
      undefined,
    ).spawns[0]?.entries;
  expect(wolves.creatures).toHaveLength(2);
  expect(entriesWith([34_463, 2])?.[0]).toMatchObject({ respawns: true });
  expect(entriesWith([34_463, 2])?.[0]).not.toHaveProperty("limit");
  expect(entriesWith([1000, 1000])?.[0]).toMatchObject({ respawns: true });
  expect(entriesWith([300, 2])?.[0]).toMatchObject({ limit: 302 });
  expect(entriesWith([300, 2])?.[0]).not.toHaveProperty("respawns");
});

test("a spawn names its own templates' drop tables, not every table of its entry", () => {
  // The entry may join a third template elsewhere, as q502's Forktail joins the wyverns; only the
  // wolves placed here count, and the table only one of them names is no sure drop.
  const tables = new Map([
    [WOLF, ["_monster__Fixture_wolf"]],
    [WOLF_BIG, ["_monster__Fixture_wolf", "_monster__Fixture_big"]],
    [DROWNER, []],
  ]);
  const own = resolveSpawns(
    "fixture-land" as never,
    drafts.drafts,
    join,
    undefined,
    undefined,
    (template) => {
      const named = tables.get(template);
      return named === undefined
        ? undefined
        : { tables: named as never, certain: new Set(named as never) };
    },
  );
  const wolves = own.spawns.find(({ id }) => id === "fixture-land/Encounter/fixture_wolves~1");
  expect(wolves?.entries).toMatchObject([
    {
      drops: ["_monster__Fixture_big", "_monster__Fixture_wolf"],
      uncertainDrops: ["_monster__Fixture_big"],
    },
  ]);
  const empty = own.spawns.find(({ id }) => id === "fixture-land/Encounter/fixture_drowners");
  expect(empty?.entries[0].drops).toEqual([]);
  expect(empty?.entries[0].uncertainDrops).toBeUndefined();
  expect(byId.get("fixture-land/Encounter/fixture_drowners")?.entries[0].drops).toBeUndefined();
});

test("a night slot is a TimeSlot, and the trigger area's diagonal is rounded to 10 m", () => {
  const wolves = byId.get("fixture-land/Encounter/fixture_wolves~1");
  expect(wolves?.conditions).toEqual([{ _tag: "TimeSlot", begin: 75600, end: 18000 }]);
  expect(wolves?.across).toBe(100);
});

test("an included tree's definition joins, and a disabled encounter waits for the story", () => {
  expect(byId.get("fixture-land/Encounter/fixture_wolves~2")).toMatchObject({
    entries: [{ entry: "BE570000-00000000-00000000-00000002", level: 30 }],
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

test("a spawn's attitude initializer is read: an encounter entry's and a community entity's", () => {
  const unnamed = drafts.drafts.find(({ tag }) => tag === "fixture_unnamed");
  expect(unnamed?.creatures).toEqual([
    { template: DROWNER, limit: undefined, tags: [QUEST_TAG] },
    { template: WOLF, limit: undefined, attitudeGroups: ["fixture_tamed"] },
  ]);
  expect(monsterCommunities.find(({ source }) => source.depotPath === NEKKERS)).toMatchObject({
    attitudeGroup: "fixture_nekker_pack",
  });
  const pack = monsterCommunities.find(({ source }) => source.depotPath === PACK);
  expect(pack?.attitudeGroup).toBeUndefined();
  expect(pack?.phases.map(({ attitudeGroup }) => attitudeGroup)).toEqual([
    undefined,
    "fixture_hunters",
  ]);
  // One draft per place: the hunt's place carries its phase's group.
  expect(
    placed.drafts
      .filter(({ source }) => source.depotPath === PACK)
      .map(({ creatures }) => creatures[0]?.attitudeGroups),
  ).toEqual([undefined, ["fixture_hunters"]]);
});

test("a spawn's tags reach the join: an encounter definition's and a community entity's", () => {
  // Encounter D's drowner carries no quest tag, so it has no level; E's and the nekkers' do.
  expect(byId.get("fixture-land/Encounter/fixture_drowners")?.entries).toEqual([
    { entry: "BE570000-00000000-00000000-00000003" },
  ]);
  expect(byId.get("fixture-land/Encounter/fixture_unnamed")?.entries[0]).toMatchObject({
    level: 12,
  });
  expect(communitySpawns.spawns[0]?.entries).toEqual([
    { entry: "BE570000-00000000-00000000-00000003", level: 12, limit: 1000 },
  ]);
});

test("entries follow definition name, and a definition no entry names still makes the spawn", () => {
  expect(byId.get("fixture-land/Encounter/fixture_unnamed")).toMatchObject({
    entries: [
      { entry: "BE570000-00000000-00000000-00000003", level: 12 },
      { entry: "BE570000-00000000-00000000-00000001", level: 5 },
    ],
    conditions: [],
    availability: "new-game",
  });
});

test("an entry's spawns are counted per region for the bestiary", () => {
  const regions = entryRegions([
    { region: "fixture-land" as never, spawns },
    { region: "far-land" as never, spawns: spawns.slice(0, 1) },
  ]);
  expect(regions.get("BE570000-00000000-00000000-00000001")).toEqual([
    { region: "fixture-land", spawns: 2 },
  ]);
  expect(regions.get("BE570000-00000000-00000000-00000003")).toEqual([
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

// Invented communities: a wolf pack whose day phase works an action point and whose quest phase has
// a cached place, and a bandit entry beside it; nekkers with no timetable, placed by spawn point; and
// the pack again in the winter copy of the world.
const PACK = "gameplay/community/fixture_wolf_pack.w2comm";
const NEKKERS = "gameplay/community/fixture_nekkers.w2comm";
const WINTER_PACK = "gameplay/community/fixture_winter_pack.w2comm";
const DEN = "levels/fixture_land/living_world/den.w2l";
const WINTER_DEN = "levels/fixture_land_winter/living_world/den.w2l";
const HOLLOW = "levels/fixture_land/quests/hollow.w2l";

interface FixturePhase {
  readonly name: string;
  readonly timetable?: string;
  readonly spawnTags?: ReadonlyArray<string>;
  readonly cached?: readonly [number, number, number];
  // `spawnTimetable[].quantity` per slot.
  readonly quantities?: ReadonlyArray<number>;
  // Given by the phase's initializers at spawn.
  readonly attitudeGroup?: string;
}

const community = (
  imports: ReadonlyArray<string>,
  entries: ReadonlyArray<{
    readonly template: number;
    readonly spawnTags?: ReadonlyArray<string>;
    // Given by the entity's initializers at spawn.
    readonly attitudeGroup?: string;
    readonly phases: ReadonlyArray<FixturePhase>;
  }>,
  timetables: ReadonlyArray<{
    readonly name: string;
    readonly layer: string;
    readonly apTag: string;
  }>,
): Uint8Array => {
  // After the entries' two chunks each, two per phase that names an attitude group.
  let next = 1 + 2 * entries.length;
  const phaseAt = new Map<FixturePhase, number>();
  for (const phase of entries.flatMap(({ phases }) => phases)) {
    if (phase.attitudeGroup === undefined) continue;
    phaseAt.set(phase, next);
    next += 2;
  }
  return writeResource({
    imports: imports.map((path) => ({ path, className: "CEntityTemplate", flags: 0 })),
    chunks: [
      {
        className: "CCommunity",
        properties: [
          prop(
            "communityTable",
            "array:2,0,CSTableEntry",
            entries.map(({ template, spawnTags, attitudeGroup, phases }, index) =>
              struct([
                prop("entities", "array:2,0,CSEntitiesEntry", [
                  struct([
                    prop("entityTemplate", "soft:CEntityTemplate", { import: template }),
                    ...optionalProp("entitySpawnTags", "TagList", spawnTags),
                    ...(attitudeGroup === undefined
                      ? []
                      : [
                          prop("initializers", "ptr:CCommunityInitializers", {
                            chunk: 1 + 2 * index,
                          }),
                        ]),
                  ]),
                ]),
                prop(
                  "storyPhases",
                  "array:2,0,CSStoryPhaseEntry",
                  phases.map((phase) =>
                    struct([
                      prop(
                        "storyPhaseName",
                        "CSStoryPhaseNames",
                        struct([prop("tags", "TagList", [phase.name])]),
                      ),
                      ...optionalProp("timetableName", "CName", phase.timetable),
                      ...(phaseAt.has(phase)
                        ? [
                            prop("initializers", "ptr:CCommunityInitializers", {
                              chunk: phaseAt.get(phase) ?? 0,
                            }),
                          ]
                        : []),
                      ...optionalProp("spawnPointTags", "TagList", phase.spawnTags),
                      ...optionalProp(
                        "spawnTimetable",
                        "array:2,0,CSStoryPhaseSpawnTimetableEntry",
                        phase.quantities?.map((quantity) =>
                          struct([prop("quantity", "Int32", quantity)]),
                        ),
                      ),
                      ...optionalProp(
                        "cachedMapPinPosition",
                        "Vector",
                        phase.cached === undefined ? undefined : vector(...phase.cached),
                      ),
                    ]),
                  ),
                ),
              ]),
            ),
          ),
          prop(
            "storyPhaseTimetable",
            "array:2,0,CSStoryPhaseTimetableEntry",
            timetables.map(({ name, layer, apTag }) =>
              struct([
                prop("name", "CName", name),
                prop("actionCategies", "array:2,0,CSStoryPhaseTimetableActionEntry", [
                  struct([
                    prop("actions", "array:2,0,CSStoryPhaseTimetableACategoriesTimetableEntry", [
                      struct([
                        prop(
                          "layerName",
                          "CLayerName",
                          struct([prop("layerName", "String", layer)]),
                        ),
                        prop(
                          "actionCategories",
                          "array:2,0,CSStoryPhaseTimetableACategoriesEntry",
                          [
                            struct([
                              prop("name", "CName", "work"),
                              prop("apTags", "array:2,0,CName", [apTag]),
                            ]),
                          ],
                        ),
                      ]),
                    ]),
                  ]),
                ]),
              ]),
            ),
          ),
        ],
      },
      // Two chunks per entry, so an entry's initializers stand at 1 + 2 × its index.
      ...entries.flatMap(({ attitudeGroup }, index): ReadonlyArray<FixtureChunk> => [
        {
          className: "CCommunityInitializers",
          parent: 0,
          properties: [
            prop("initializers", "array:2,0,ptr:ISpawnTreeInitializer", handles([2 + 2 * index])),
          ],
        },
        attitudeInitializer(1 + 2 * index, attitudeGroup ?? "none"),
      ]),
      ...[...phaseAt].flatMap(([phase, at]): ReadonlyArray<FixtureChunk> => [
        {
          className: "CCommunityInitializers",
          parent: 0,
          properties: [
            prop("initializers", "array:2,0,ptr:ISpawnTreeInitializer", handles([at + 1])),
          ],
        },
        attitudeInitializer(at, phase.attitudeGroup ?? "none"),
      ]),
    ],
  });
};

const communityGame = gameWith({
  [PACK]: community(
    [WOLF, BANDIT],
    [
      {
        template: 0,
        phases: [
          { name: "Default", timetable: "pack_day" },
          { name: "q101_hunt", cached: [300, 40, 0], attitudeGroup: "fixture_hunters" },
        ],
      },
      { template: 1, phases: [{ name: "Default", timetable: "pack_day" }] },
    ],
    [
      {
        name: "pack_day",
        layer: "living_world\\den;levels\\fixture_land\\fixture_land",
        apTag: "wolf_den_ap",
      },
    ],
  ),
  [NEKKERS]: community(
    [DROWNER],
    [
      {
        template: 0,
        spawnTags: [QUEST_TAG],
        attitudeGroup: "fixture_nekker_pack",
        phases: [
          { name: "Default", spawnTags: ["nekker_sp"], cached: [510, 0, 0], quantities: [1, 1000] },
          { name: "q102_gone", spawnTags: ["nowhere_sp"] },
          { name: "q103_wave", spawnTags: ["nekker_sp"], quantities: [0] },
        ],
      },
    ],
    [],
  ),
  [WINTER_PACK]: community(
    [WOLF],
    [{ template: 0, phases: [{ name: "Default", timetable: "winter_day", cached: [100, 0, 0] }] }],
    [
      {
        name: "winter_day",
        layer: "living_world\\den;levels\\fixture_land_winter\\fixture_land",
        apTag: "wolf_den_ap",
      },
    ],
  ),
});
const monsterCommunities = readCommunityMerchants(
  communityGame,
  (template) => join(template) !== undefined,
);
const place = (depotPath: string, x: number): TaggedPlace => ({
  position: { x, y: 0, z: 0 } as never,
  bundle: "world.bundle",
  depotPath,
  chunk: 0,
});
const PLACES: ReadonlyMap<string, ReadonlyArray<TaggedPlace>> = new Map([
  ["wolf_den_ap", [place(DEN, 200), place(WINTER_DEN, 205)]],
  // The winter copy stands nearest the cached place, but only the map's world places.
  ["nekker_sp", [place(HOLLOW, 500), place(WINTER_DEN, 509), place(HOLLOW, 900)]],
]);
const placed = communityDrafts(
  monsterCommunities,
  { places: { find: (tag) => PLACES.get(tag) ?? [] }, layerPoints: new Map(), hidden: [HOLLOW] },
  { mapWorld: "fixture_land", regionWorlds: ["fixture_land", "fixture_land_winter"] },
);
const communitySpawns = resolveSpawns("fixture-land" as never, placed.drafts, join, undefined);

test("only a community entity whose template joins is read for the monsters", () => {
  expect(
    monsterCommunities.map(({ source, template }) => [source.depotPath, source.entry, template]),
  ).toEqual([
    [NEKKERS, 0, DROWNER],
    [WINTER_PACK, 0, WOLF],
    [PACK, 0, WOLF],
  ]);
});

test("a community gives a spawn per place and keeps even a timetable quantity of 1,000 finite", () => {
  expect(communitySpawns.spawns).toEqual([
    {
      id: "fixture-land/Community/fixture_nekkers",
      position: { x: 500, y: 0, z: 0 },
      across: 0,
      entries: [{ entry: "BE570000-00000000-00000000-00000003", level: 12, limit: 1000 }],
      conditions: [
        { _tag: "StoryPhase", phase: "Default" },
        { _tag: "HiddenLayer", layer: HOLLOW },
      ],
      availability: "story",
      expansion: "base",
      source: {
        _tag: "Community",
        bundle: "world.bundle",
        depotPath: NEKKERS,
        entry: 0,
        entity: 0,
      },
    },
    {
      id: "fixture-land/Community/fixture_wolf_pack~1",
      position: { x: 200, y: 0, z: 0 },
      across: 0,
      entries: [{ entry: "BE570000-00000000-00000000-00000001", level: 5 }],
      conditions: [{ _tag: "StoryPhase", phase: "Default" }],
      availability: "story",
      expansion: "base",
      source: { _tag: "Community", bundle: "world.bundle", depotPath: PACK, entry: 0, entity: 0 },
    },
    {
      id: "fixture-land/Community/fixture_wolf_pack~2",
      position: { x: 300, y: 40, z: 0 },
      across: 0,
      entries: [{ entry: "BE570000-00000000-00000000-00000001", level: 5 }],
      conditions: [{ _tag: "StoryPhase", phase: "q101_hunt" }],
      availability: "story",
      expansion: "base",
      source: { _tag: "Community", bundle: "world.bundle", depotPath: PACK, entry: 0, entity: 0 },
    },
  ]);
  expect(() =>
    Schema.encodeSync(MonstersFile)({
      region: "fixture-land" as never,
      spawns: communitySpawns.spawns,
    }),
  ).not.toThrow();
});

test("a community phase of the winter world gives no spawn, though its tag repeats in the map's world; nor does a slot of quantity 0", () => {
  expect(communitySpawns.spawns.some(({ source }) => source.depotPath === WINTER_PACK)).toBe(false);
  // The nekkers' q102 phase names no world and no spawn point is placed: in no region, not counted.
  expect(placed.phases).toEqual({ placed: 3, unplaced: 0, otherWorld: 1, none: 1 });
});

test("encounter and community spawns are ordered by their file, then chunk or entry", () => {
  const both = resolveSpawns(
    "fixture-land" as never,
    [...drafts.drafts, ...placed.drafts],
    join,
    undefined,
  );
  expect(both.spawns.map(({ id }) => id)).toEqual([
    "fixture-land/Community/fixture_nekkers",
    "fixture-land/Community/fixture_wolf_pack~1",
    "fixture-land/Community/fixture_wolf_pack~2",
    ...spawns.map(({ id }) => id),
  ]);
  expect(both.collisions.map(({ kind, tag }) => [kind, tag])).toEqual([
    ["Community", "fixture_wolf_pack"],
    ["Encounter", "fixture_wolves"],
  ]);
});
