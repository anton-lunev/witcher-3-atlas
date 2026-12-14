import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  FloorId,
  type MerchantCondition,
  type MonsterCondition,
  StringId,
} from "../../src/data/schema.ts";
import { feature } from "../builders.ts";
import { guardianQuestReader } from "../../tools/extract/guardian-quests.ts";
import { readLayer } from "../../tools/extract/layers.ts";
import { createCoverage } from "../../tools/extract/report.ts";
import {
  type JoinTemplate,
  type MonsterJoin,
  buildMonsters,
  createMonsterCollector,
  encounterDrafts,
  guardQuestOf,
  resolveSpawns,
} from "../../tools/extract/monsters.ts";
import { spawnTreesFor } from "../../tools/extract/spawn-tree.ts";
import { journalBlock, journalPath } from "../../tools/fixtures/quests.ts";
import {
  type FixtureChunk,
  type FixtureValue,
  prop,
  vector,
  writeResource,
} from "../../tools/fixtures/write-resource.ts";
import { emptyDir, fixtureRegion, gameWith, sourceRow } from "./helpers.ts";

// An invented living-world encounter, as `gf_poe_02` holds Velen's guarded treasures: branches
// whose initializers name the area their creatures guard, which other layers place by tag.
// - The hag's branch overrides the generic area of the template it includes, whose tag also stands
//   in the encounter's area; the same hag tag stands outside it too, for another encounter.
// - The wolves' entry names its own area below a branch that does not override it.
// - The drowner's area tag is carried by an entity with no area, so it stays at the encounter.
const ENCOUNTER_LAYER = "levels/fixture_land/living_world/poe/encounter.w2l";
const AREA_LAYER = "levels/fixture_land/living_world/poe/areas.w2l";
const HAG_TREE = "fixtures/monsters/fixture_hag.spawntree";
const HAG = "fixtures/monsters/hag.w2ent";
const WOLF = "fixtures/monsters/wolf.w2ent";
const DROWNER = "fixtures/monsters/drowner.w2ent";

const JOINS: ReadonlyMap<string, MonsterJoin> = new Map<string, MonsterJoin>([
  [HAG, { entry: "BE570000-00000000-00000000-00000011", level: 8 }],
  [WOLF, { entry: "BE570000-00000000-00000000-00000012", level: 5 }],
  [DROWNER, { entry: "BE570000-00000000-00000000-00000013", level: 9 }],
]);
const join: JoinTemplate = (template) => JOINS.get(template);

const handles = (indices: ReadonlyArray<number>): FixtureValue =>
  indices.map((chunk) => ({ chunk }));
const at = (x: number, y: number) => ({ transform: { position: { x, y, z: 0 } } });
const box = (
  className: string,
  parent: number,
  [minX, minY]: readonly [number, number],
  [maxX, maxY]: readonly [number, number],
): FixtureChunk => ({
  className,
  parent,
  properties: [
    prop("boundingBox", "Box", {
      struct: [
        prop("Min", "Vector", vector(minX, minY, -5)),
        prop("Max", "Vector", vector(maxX, maxY, 5)),
      ],
    }),
  ],
});
const guardArea = (parent: number, tag: string, override = false): FixtureChunk => ({
  className: "CSpawnTreeInitializerGuardArea",
  parent,
  properties: [
    prop("guardAreaTag", "CName", tag),
    ...(override ? [prop("overrideDeepInitializers", "Bool", true)] : []),
  ],
});
const decorator = (
  parent: number,
  child: number,
  initializers: ReadonlyArray<number>,
): FixtureChunk => ({
  className: "CSpawnTreeDecoratorInitializersList",
  parent,
  properties: [
    prop("childNode", "ptr:ISpawnTreeBaseNode", { chunk: child }),
    prop("topInitializers", "array:2,0,ptr:ISpawnTreeInitializer", handles(initializers)),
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
const definition = (parent: number, name: string, template: number): FixtureChunk => ({
  className: "CEncounterCreatureDefinition",
  parent,
  properties: [
    prop("definitionName", "CName", name),
    prop("entityTemplate", "soft:CEntityTemplate", { import: template }),
  ],
});
const tagged = (tag: string, x: number, y: number): FixtureChunk => ({
  className: "CEntity",
  parent: 0,
  properties: [prop("tags", "TagList", [tag]), prop("transform", "EngineTransform", at(x, y))],
});

// Imports: 0 the hag tree, 1 wolf, 2 drowner.
const encounterLayer = writeResource({
  imports: [
    { path: HAG_TREE, className: "CSpawnTree", flags: 0 },
    { path: WOLF, className: "CEntityTemplate", flags: 0 },
    { path: DROWNER, className: "CEntityTemplate", flags: 0 },
  ],
  chunks: [
    /* 0 */ { className: "CLayer", properties: [] },
    /* 1 */ {
      className: "CEncounter",
      parent: 0,
      properties: [
        prop("tags", "TagList", ["fixture_poe"]),
        prop("transform", "EngineTransform", at(0, 0)),
        prop("spawnTree", "ptr:ISpawnTreeBaseNode", { chunk: 2 }),
        prop("creatureDefinition", "array:2,0,ptr:CEncounterCreatureDefinition", handles([12, 13])),
      ],
    },
    /* 2 */ {
      className: "CSpawnTreeParallelNode",
      parent: 1,
      properties: [prop("childNodes", "array:2,0,ptr:ISpawnTreeBaseNode", handles([3, 6, 10]))],
    },
    /* 3 */ decorator(2, 4, [5]),
    /* 4 */ {
      className: "CSpawnTreeIncludeTreeNode",
      parent: 3,
      properties: [prop("spawnTree", "handle:CSpawnTree", { import: 0 })],
    },
    /* 5 */ guardArea(3, "fixture_ga_hag", true),
    /* 6 */ decorator(2, 7, [9]),
    /* 7 */ entry(6, "wolf", [8]),
    /* 8 */ guardArea(7, "fixture_ga_wolves_inner"),
    /* 9 */ guardArea(6, "fixture_ga_wolves_outer"),
    /* 10 */ entry(2, "drowner", [11]),
    /* 11 */ guardArea(10, "fixture_ga_no_area"),
    /* 12 */ definition(1, "wolf", 1),
    /* 13 */ definition(1, "drowner", 2),
    /* 14 */ box("CTriggerAreaComponent", 1, [-100, -100], [100, 100]),
  ],
});

const areaLayer = writeResource({
  imports: [],
  chunks: [
    /* 0 */ { className: "CLayer", properties: [] },
    /* 1 */ tagged("fixture_ga_hag", 40, 30),
    /* 2 */ box("CAreaComponent", 1, [30, 20], [50, 40]),
    /* 3 */ tagged("fixture_ga_hag", 400, 0),
    /* 4 */ box("CAreaComponent", 3, [390, -10], [410, 10]),
    /* 5 */ tagged("fixture_ga_wolves_inner", -50, -60),
    /* 6 */ box("CAreaComponent", 5, [-60, -70], [40, 30]),
    /* 7 */ tagged("fixture_ga_wolves_outer", 60, -60),
    /* 8 */ box("CAreaComponent", 7, [50, -70], [70, -50]),
    /* 9 */ tagged("generic_ga_hag", -20, 50),
    /* 10 */ box("CAreaComponent", 9, [-30, 40], [-10, 60]),
    /* 11 */ tagged("fixture_ga_no_area", 5, 5),
  ],
});

const hagTree = writeResource({
  imports: [{ path: HAG, className: "CEntityTemplate", flags: 0 }],
  chunks: [
    {
      className: "CSpawnTree",
      properties: [
        prop("rootNode", "ptr:ISpawnTreeBaseNode", { chunk: 1 }),
        prop("creatureDefinition", "array:2,0,ptr:CEncounterCreatureDefinition", handles([3])),
      ],
    },
    decorator(0, 2, [4]),
    entry(1, "hag"),
    definition(0, "hag", 0),
    guardArea(1, "generic_ga_hag"),
  ],
});

const game = gameWith({
  [ENCOUNTER_LAYER]: encounterLayer,
  [AREA_LAYER]: areaLayer,
  [HAG_TREE]: hagTree,
});
const collector = createMonsterCollector(
  game,
  join,
  spawnTreesFor(game, (template) => join(template) !== undefined),
  [],
);
// The area layer sorts first, but the areas are looked up only once every layer is read.
for (const layer of game.list(".w2l").toReversed())
  collector.visitor(readLayer(game, layer), layer);
const drafts = encounterDrafts(
  collector.encounters(),
  collector.nests(),
  [],
  collector.guardAreas(),
);
const { spawns } = resolveSpawns("fixture-land" as never, drafts.drafts, join, undefined);

test("only a tagged entity with an area is a guard area", () => {
  // The encounter's own trigger area counts too; the drowner's tagged entity has no area.
  expect([...collector.guardAreas().keys()].toSorted()).toEqual([
    "fixture_ga_hag",
    "fixture_ga_wolves_inner",
    "fixture_ga_wolves_outer",
    "fixture_poe",
    "generic_ga_hag",
  ]);
});

test("each guard area in the encounter's area is a spawn of its own; the rest stays at the encounter", () => {
  expect(
    spawns.map(({ id, position: { x, y }, across, entries }) => ({
      id,
      x,
      y,
      across,
      entries: entries.map(({ entry }) => entry),
    })),
  ).toEqual([
    {
      id: "fixture-land/Encounter/fixture_ga_hag",
      x: 40,
      y: 30,
      across: 30,
      entries: ["BE570000-00000000-00000000-00000011"],
    },
    {
      id: "fixture-land/Encounter/fixture_ga_wolves_inner",
      x: -50,
      y: -60,
      across: 140,
      entries: ["BE570000-00000000-00000000-00000012"],
    },
    {
      id: "fixture-land/Encounter/fixture_poe",
      x: 0,
      y: 0,
      across: 280,
      entries: ["BE570000-00000000-00000000-00000013"],
    },
  ]);
  expect(spawns.every(({ source }) => source._tag === "Encounter" && source.chunk === 1)).toBe(
    true,
  );
  expect(drafts.guardAreas).toEqual({ placed: 2, notInArea: 1 });
});

const regionInput = {
  collector,
  join,
  communities: [],
  places: { find: () => [] },
  hidden: [],
  worldDirs: fixtureRegion.worldDirs,
};

test("a treasure links the nearest guard area covering it and any within 10 m of that, otherwise the nearest spawn within 50 m", () => {
  const shared = feature("shared", "BossAndTreasure", 40, 30);
  const wolvesOnly = feature("far_centre", "BossAndTreasure", 5, 5);
  const nearest = feature("nearest", "BossAndTreasure", 0, 35);
  const tie = feature("tie", "BossAndTreasure", 42.5, -15);
  const edge = feature("edge", "BossAndTreasure", 90, 30);
  const outside = feature("outside", "BossAndTreasure", 91, 30);
  const coverage = createCoverage();
  const result = buildMonsters({ coverage }, fixtureRegion.id, emptyDir(), {
    ...regionInput,
    features: [edge, nearest, outside, shared, tie, wolvesOnly, feature("other", "RoadSign")],
    floorAt: undefined,
  });
  expect(result.spawns.map(({ id, guards }) => [id, guards])).toEqual([
    ["fixture-land/Encounter/fixture_ga_hag", [edge.id, shared.id, tie.id]],
    ["fixture-land/Encounter/fixture_ga_wolves_inner", [wolvesOnly.id]],
    ["fixture-land/Encounter/fixture_poe", [nearest.id, tie.id]],
  ]);
  expect(sourceRow(coverage.build("fixture"), "monster-guardians", fixtureRegion.id)).toMatchObject(
    {
      found: 6,
      emitted: 5,
      skipped: [{ reason: "no guard area and no spawn within 50 m", count: 1 }],
    },
  );
});

test("a treasure matches spawns on its own floor first, then spawns with no floor, never another floor", () => {
  const cellar = feature("cellar", "BossAndTreasure", 5, 5, { z: -4 });
  const upstairs = feature("upstairs", "BossAndTreasure", 0, 35, { z: 4 });
  const floor = Schema.decodeSync(FloorId);
  const result = buildMonsters({ coverage: createCoverage() }, fixtureRegion.id, emptyDir(), {
    ...regionInput,
    features: [cellar, upstairs],
    floorAt: ({ x, y, z }) => {
      if (z < 0 || (x === 0 && y === 0)) return floor("fixture-land/cellar/0");
      return z > 0 ? floor("fixture-land/attic/1") : undefined;
    },
  });
  expect(result.spawns.flatMap(({ id, guards }) => (guards ?? []).map((pin) => [id, pin]))).toEqual(
    [
      ["fixture-land/Encounter/fixture_ga_hag", upstairs.id],
      ["fixture-land/Encounter/fixture_poe", cellar.id],
    ],
  );
});

test("an overriding branch's area wins over its template's; otherwise the deeper one does", () => {
  const occurrences = collector
    .encounters()[0]
    ?.creatures.map(({ name, occurrences: [first] }) => [name, first?.guardArea]);
  expect(occurrences).toEqual([
    ["drowner", "fixture_ga_no_area"],
    ["hag", "fixture_ga_hag"],
    ["wolf", "fixture_ga_wolves_inner"],
  ]);
});

const journal = (baseName: string, titleStringId: number) => ({
  baseName,
  depotPath: `quests/${baseName}.journal`,
  guid: `A0000000-00000000-00000000-00000${titleStringId}`,
  titleStringId,
});
const contract = journal("sq900_contract", 900);
const smith = journal("mq901_smith", 901);
const errand = journal("sq900_errand", 903);
const graph = (guid: string, group: string, factId: string) =>
  writeResource({
    chunks: [
      { className: "CQuestGraph", properties: [] },
      journalBlock(0, 2),
      journalPath(1, guid),
      {
        className: "CQuestLayersHiderBlock",
        parent: 0,
        properties: [prop("layersToHide", "array:2,0,String", [group])],
      },
      ...[factId, "sq900_shared_done"].map((id) => ({
        className: "CQuestFactsDBChangingBlock",
        parent: 0,
        properties: [prop("factID", "String", id)],
      })),
    ],
  });
const graphs = gameWith({
  "quests/sq900_errand.w2quest": graph(errand.guid, "nest", "sq900_errand_done"),
  "quests/sq900_contract/end.w2phase": graph(
    contract.guid,
    "Quests\\sq900_errand\\nest",
    "sq900_beast_completed",
  ),
});
const markString = (id: number) => Schema.decodeSync(StringId)(String(id));
const questOf = guardianQuestReader(graphs, [errand, contract, smith], markString);
const questLayer = (code: string): MerchantCondition => ({
  _tag: "HiddenLayer",
  layer: `levels/fixture_land/quests/${code}_errand/nest/encounter/${code}_beast.w2l`,
});
const fact = (
  name: string,
  operator: "=" | ">" | ">=" | "<",
  value: number,
): MerchantCondition => ({
  _tag: "Fact",
  fact: name,
  operator,
  value,
});

test("a guardian shown by a quest's layer is there during that quest; one gated by its done fact after it", () => {
  const conditions: ReadonlyMap<string, ReadonlyArray<MerchantCondition>> = new Map([
    ["fixture_ga_hag", [questLayer("sq900"), { _tag: "DisabledEncounter" }]],
    ["fixture_ga_wolves_inner", [fact("mq901_finished_smith", ">=", 1)]],
    ["fixture_poe", [questLayer("sq902")]],
  ]);
  const gated = drafts.drafts.map((draft) => ({
    ...draft,
    phases: [{ conditions: conditions.get(draft.tag) ?? [], slot: undefined }],
  }));
  const treasures = [
    feature("shared", "BossAndTreasure", 40, 30),
    feature("far_centre", "BossAndTreasure", 5, 5),
    feature("nearest", "BossAndTreasure", 0, 35),
  ];
  const linked = resolveSpawns(
    fixtureRegion.id,
    gated,
    join,
    undefined,
    undefined,
    undefined,
    treasures,
    questOf,
  );
  expect(linked.spawns.map(({ id, guardQuest }) => [id, guardQuest])).toEqual([
    [
      "fixture-land/Encounter/fixture_ga_hag",
      { quest: contract.guid, titleStringId: "900", when: "during" },
    ],
    [
      "fixture-land/Encounter/fixture_ga_wolves_inner",
      { quest: smith.guid, titleStringId: "901", when: "after" },
    ],
    ["fixture-land/Encounter/fixture_poe", undefined],
  ]);
  const unguarded = resolveSpawns(
    fixtureRegion.id,
    gated,
    join,
    undefined,
    undefined,
    undefined,
    treasures.slice(0, 1),
    questOf,
  );
  expect(unguarded.spawns.map(({ guardQuest }) => guardQuest?.when)).toEqual([
    "during",
    undefined,
    undefined,
  ]);
});

test("a guardian without a quest condition, or with an unclear one, gets no quest", () => {
  const none = (conditions: ReadonlyArray<MonsterCondition>) => guardQuestOf(conditions, questOf);
  expect(none([])).toBeUndefined();
  expect(
    none([{ _tag: "DisabledEncounter" }, { _tag: "TimeSlot", begin: 0, end: 3600 }]),
  ).toBeUndefined();
  expect(
    none([{ _tag: "HiddenLayer", layer: "levels/fixture_land/living_world/mq901_nest.w2l" }]),
  ).toBeUndefined();
  expect(none([fact("sq900_beast_completed", "<", 1)])).toBeUndefined();
  expect(none([fact("mq901_done", "=", 0)])).toBeUndefined();
  expect(none([fact("mq901_talked_to_smith", ">=", 1)])).toBeUndefined();
  expect(none([fact("mq901_unfinished", ">=", 1)])).toBeUndefined();
  expect(none([questLayer("sq900"), fact("mq901_beast_done", ">", 0)])).toBeUndefined();
  expect(none([questLayer("sq900"), fact("sq900_beast_completed", "=", 1)])).toBeUndefined();
  expect(none([fact("sq900_beast_completed", ">", 0)])).toEqual({
    quest: contract.guid,
    titleStringId: "900",
    when: "after",
  });
});

test("one layer naming two quest codes cannot identify a guardian's quest", () => {
  const layer = "levels/fixture_land/quests/mq901_smith/sq900_beast.w2l";
  expect(guardQuestOf([{ _tag: "HiddenLayer", layer }], questOf)).toBeUndefined();
});

test("a shared code needs one matching graph owner regardless of journal order", () => {
  const reversed = guardianQuestReader(graphs, [contract, errand], markString);
  for (const reader of [questOf, reversed]) {
    expect(guardQuestOf([questLayer("sq900")], reader)?.quest).toBe(contract.guid);
    expect(guardQuestOf([fact("sq900_errand_done", "=", 1)], reader)?.quest).toBe(errand.guid);
    expect(guardQuestOf([fact("sq900_shared_done", ">=", 1)], reader)).toBeUndefined();
    expect(guardQuestOf([fact("sq900_unclaimed_done", ">", 0)], reader)).toBeUndefined();
  }
});

test("a guardian gets no quest when its journal or string table lacks the title", () => {
  const untitled = guardianQuestReader(
    graphs,
    [{ ...smith, titleStringId: undefined }],
    markString,
  );
  const missing = guardianQuestReader(graphs, [smith], () => undefined);
  expect(guardQuestOf([questLayer("mq901")], untitled)).toBeUndefined();
  expect(guardQuestOf([questLayer("mq901")], missing)).toBeUndefined();
});
