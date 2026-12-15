import { Schema } from "effect";
import { expect, test } from "vitest";
import { type Merchant, MerchantsFile, WorldPosition } from "../../src/data/schema.ts";
import { openGame } from "../../tools/extract/game.ts";
import {
  availabilityOf,
  type CommunityMerchant,
  communityFamily,
  type EncounterMerchant,
  nameClass,
  readMerchantSources,
  resolveMerchants,
} from "../../tools/extract/merchants.ts";
import { createTagIndex } from "../../tools/extract/quests.ts";
import {
  CELLAR,
  HERBALIST,
  INNKEEPER,
  LOST_TRADER,
  PEDDLER,
  QUEST_VENDOR,
  SCENE_VENDOR,
  SMITH,
  STALL_ARMORER,
  UNUSED_VENDOR,
} from "../../tools/fixtures/merchants.ts";
import { extractFixture } from "./fixture-atlas.ts";
import { openFixture, sourceRow } from "./helpers.ts";

const ACTION_POINTS = "levels/fixture_land/living_world/fixture_market/actionpoints.w2l";

const { gameRoot, data, readRegion } = await extractFixture();
const file = readRegion(data.manifest.files.merchants, MerchantsFile);

const merchantById = new Map<string, Merchant>(
  file.merchants.map((merchant) => [merchant.id, merchant]),
);
const merchant = (id: string) => {
  const found = merchantById.get(id);
  if (found === undefined) throw new Error(`no merchant ${id}`);
  return found;
};

test("every merchant template is read from its components, with the defaults where none is stored", () => {
  const game = openGame(gameRoot);
  try {
    const sources = readMerchantSources(game);
    expect([...sources.templates.keys()].toSorted()).toEqual(
      [
        HERBALIST,
        INNKEEPER,
        LOST_TRADER,
        PEDDLER,
        QUEST_VENDOR,
        SCENE_VENDOR,
        SMITH,
        STALL_ARMORER,
        UNUSED_VENDOR,
      ].toSorted(),
    );
    expect(sources.templates.get(SMITH)).toEqual({
      path: SMITH,
      pinType: "Blacksmith",
      pinTypes: ["Blacksmith"],
      craftsman: [{ type: "Smith", level: "Master" }],
      stock: ["_store__fixture_trader", "fixture_odds"],
      funds: "Rich",
      displayName: 9000800,
    });
    // No pin type, an empty loot name; no funds and no name stored.
    expect(sources.templates.get(PEDDLER)).toMatchObject({
      pinType: "Shopkeeper",
      stock: ["_store__fixture_trader"],
      funds: "Poor",
    });
    expect(sources.templates.get(LOST_TRADER)).toMatchObject({
      funds: "Avg",
      displayName: undefined,
    });
    expect(sources.templates.get(STALL_ARMORER)).toMatchObject({ pinType: "Archmaster" });
    expect([...sources.trees]).toEqual(["fixtures/merchants/fixture_stalls.spawntree"]);
    expect(sources.communities.map(({ template, source }) => [template, source.entry])).toEqual([
      [HERBALIST, 0],
      [INNKEEPER, 1],
      [LOST_TRADER, 2],
      [INNKEEPER, 3],
    ]);
    // The quest graphs name no template themselves; they play scenes that do (the Gwent part's
    // scene names the innkeeper).
    expect([...sources.inScenes].toSorted()).toEqual(
      [INNKEEPER, QUEST_VENDOR, SCENE_VENDOR].toSorted(),
    );
    expect([...sources.inQuestGraphs].toSorted()).toEqual([INNKEEPER, QUEST_VENDOR].toSorted());
  } finally {
    game.close();
  }
});

test("each merchant has one location of its kind, and the file is listed in the manifest", () => {
  expect(data.manifest.files.merchants).toMatch(/^merchants\.[0-9a-f]{16}\.json$/);
  expect(file.region).toBe("fixture-land");
  expect(file.merchants.map(({ id, location }) => [id, location._tag])).toEqual([
    ["fixture-land/Archmaster/fixture_stall_armorer", "ActionPoint"],
    ["fixture-land/Blacksmith/fixture_smith", "ActionPoint"],
    ["fixture-land/Herbalist/fixture_herbalist", "ActionPoint"],
    ["fixture-land/Innkeeper/fixture_innkeeper", "Cached"],
    ["fixture-land/Shopkeeper/fixture_lost_trader", "Unresolved"],
    ["fixture-land/Shopkeeper/fixture_peddler", "EncounterArea"],
  ]);
  expect(merchant("fixture-land/Shopkeeper/fixture_peddler").location).toEqual({
    _tag: "EncounterArea",
    centre: { x: 20, y: -60, z: 2 },
  });
  expect(merchant("fixture-land/Shopkeeper/fixture_lost_trader").location).toEqual({
    _tag: "Unresolved",
    reason: "tag-not-placed",
    tag: "fixture_nowhere_ap",
  });
});

test("the smith works at the middle one of his three stalls by day, and in the ruins after the fire", () => {
  const smith = merchant("fixture-land/Blacksmith/fixture_smith");
  expect(smith).toMatchObject({
    template: SMITH,
    pinType: "Blacksmith",
    nameStringId: "9000800",
    craftsman: [{ type: "Smith", level: "Master" }],
    stock: ["_store__fixture_trader", "fixture_odds"],
    funds: "Rich",
    expansion: "base",
    location: {
      _tag: "ActionPoint",
      position: { x: 31, y: -50, z: 2 },
      tag: "fixture_smith_ap",
      layer: ACTION_POINTS,
      schedule: "day",
    },
    // The first quest phase is not proven active in a new game, so it depends on the story.
    conditions: [{ _tag: "EncounterPhase", phase: "market", first: true }],
    availability: "story",
    source: {
      _tag: "Encounter",
      depotPath: "levels/fixture_land/living_world/fixture_market/encounter.w2l",
      chunk: 1,
      definition: "smith",
    },
  });
  expect(smith.interior).toBeUndefined();
  expect(smith.alternatives).toEqual([
    {
      location: {
        _tag: "ActionPoint",
        position: { x: 35, y: -80, z: 1 },
        tag: "fixture_smith_ruins_ap",
        layer: ACTION_POINTS,
        schedule: "day",
      },
      conditions: [
        { _tag: "EncounterPhase", phase: "after_fire", first: false },
        { _tag: "Fact", fact: "fixture_fire_done", operator: ">=", value: 1 },
      ],
      availability: "story",
      source: smith.source,
    },
  ]);
});

test("the armorer of an included tree is an arch master, sourced to the tree over the encounter's stale copy", () => {
  expect(merchant("fixture-land/Archmaster/fixture_stall_armorer")).toMatchObject({
    template: STALL_ARMORER,
    craftsman: [{ type: "Armorer", level: "ArchMaster" }],
    funds: "Avg",
    location: { _tag: "ActionPoint", position: { x: 45, y: -55, z: 2 } },
    conditions: [{ _tag: "EncounterPhase", phase: "market", first: true }],
    alternatives: [],
    source: { definition: "stall", spawnTree: "fixtures/merchants/fixture_stalls.spawntree" },
  });
});

test("same-name merchants in two trees get suffixes in tree path order regardless of visit order", () => {
  const sources = readMerchantSources(openFixture(gameRoot));
  const stall = (spawnTree: string): EncounterMerchant => ({
    template: STALL_ARMORER,
    source: {
      _tag: "Encounter",
      bundle: "world.bundle",
      depotPath: "levels/fixture_land/stalls.w2l",
      chunk: 1,
      definition: "stall",
      spawnTree,
    },
    centre: Schema.decodeSync(WorldPosition)({ x: 20, y: -60, z: 2 }),
    conditions: [],
    occurrences: [{ conditions: [], apTags: [], layers: [], slot: undefined }],
  });
  const east = stall("east.spawntree");
  const west = stall("west.spawntree");
  for (const encounters of [
    [west, east],
    [east, west],
  ]) {
    const { file } = resolveMerchants(
      { id: data.manifest.id, worldDirs: ["fixture_land"] },
      {
        sources: { ...sources, communities: [] },
        encounters,
        places: createTagIndex(),
        layerPoints: new Map(),
        interiors: undefined,
        hidden: [],
      },
      { useString: () => undefined, useKey: () => undefined },
    );
    expect(file.merchants.map(({ id, source }) => [id, source])).toEqual([
      ["fixture-land/Archmaster/fixture_stall_armorer~1", east.source],
      ["fixture-land/Archmaster/fixture_stall_armorer~2", west.source],
    ]);
  }
});

test("the herbalist's shop is inside the house, and the cellar of the other story phase is an alternative", () => {
  const herbalist = merchant("fixture-land/Herbalist/fixture_herbalist");
  expect(herbalist.interior).toEqual({
    instanceId: "B0000000-00000000-00000000-00000001",
    floorId: "B0000000-00000000-00000000-00000001.E0000000-00000000-00000000-00000002",
  });
  // A community's own default phase wins among story phases; a story phase is never proven.
  expect(herbalist.conditions).toEqual([
    { _tag: "StoryPhase", phase: "fixture_herbalist_default" },
  ]);
  expect(herbalist.availability).toBe("story");
  // The cellar's action names a layer and no tags: its untagged action point places it.
  expect(herbalist.alternatives).toEqual([
    {
      location: {
        _tag: "ActionPoint",
        position: { x: -60, y: -40, z: 0 },
        layer: CELLAR,
        schedule: "day",
      },
      conditions: [{ _tag: "StoryPhase", phase: "fixture_after_fire" }],
      availability: "story",
      source: herbalist.source,
    },
  ]);
});

test("two entries of the innkeeper in one community file are one merchant with two phases", () => {
  const innkeeper = merchant("fixture-land/Innkeeper/fixture_innkeeper");
  expect(innkeeper.location).toEqual({
    _tag: "Cached",
    position: { x: 60, y: -40, z: 2 },
    phase: "fixture_inn_open",
  });
  expect(innkeeper.source).toMatchObject({ _tag: "Community", entry: 1 });
  expect(innkeeper.alternatives).toEqual([
    {
      location: { _tag: "Cached", position: { x: 60.5, y: -40, z: 2 }, phase: "fixture_inn_late" },
      conditions: [{ _tag: "StoryPhase", phase: "fixture_inn_late" }],
      availability: "story",
      source: { ...innkeeper.source, entry: 3 },
    },
  ]);
});

test("the pin types name their strings, the innkeeper's by ID and the herbalist's by its own key", () => {
  expect(file.pinTypes).toEqual([
    { pinType: "Archmaster", nameStringId: "9000813" },
    { pinType: "Blacksmith", nameStringId: "9000812" },
    { pinType: "Herbalist", nameStringId: "9000814", descriptionStringId: "9000815" },
    { pinType: "Innkeeper", nameStringId: "175619", descriptionStringId: "9000811" },
    { pinType: "Shopkeeper", nameStringId: "9000810", descriptionStringId: "9000811" },
  ]);
  expect(data.strings.strings).toMatchObject({
    "175619": "Innkeeper",
    "9000802": "Fixture Herbalist",
  });
});

test("coverage counts the far phase, the scene-only and unused templates, and the unresolved trader", () => {
  expect(sourceRow(data.coverage, "merchants", "fixture-land")).toEqual({
    family: "merchants",
    region: "fixture-land",
    found: 6,
    emitted: 6,
    skipped: [],
  });
  // The herbalist's far phase names a world outside Fixture Land.
  expect(sourceRow(data.coverage, "merchant-phases", "fixture-land")).toEqual({
    family: "merchant-phases",
    region: "fixture-land",
    found: 10,
    emitted: 9,
    skipped: [{ reason: "placed in another region", count: 1 }],
  });
  expect(sourceRow(data.coverage, "merchant-templates", undefined)).toEqual({
    family: "merchant-templates",
    found: 9,
    emitted: 6,
    skipped: [
      { reason: "in no encounter, community, quest graph or scene", count: 1 },
      { reason: "named by a quest graph", count: 1 },
      { reason: "only in scenes", count: 1 },
    ],
  });
  expect(data.coverage.unresolved.filter(({ kind }) => kind === "merchant")).toEqual([
    {
      kind: "merchant",
      reference: "fixture-land/Shopkeeper/fixture_lost_trader",
      reason: "tag-not-placed: fixture_nowhere_ap",
    },
  ]);
});

test("the peddler's encounter has one unnamed phase and a fact that holds at 0, so a new game has him", () => {
  expect(merchant("fixture-land/Shopkeeper/fixture_peddler")).toMatchObject({
    location: { _tag: "EncounterArea", centre: { x: 20, y: -60, z: 2 } },
    conditions: [{ _tag: "Fact", fact: "fixture_peddler_gone", operator: "=", value: 0 }],
    availability: "new-game",
    source: { chunk: 14, definition: "peddler" },
  });
});

test("only facts that hold at 0 make a phase available in a new game", () => {
  const fact = (operator: "=" | ">=" | "<", value: number) =>
    ({ _tag: "Fact", fact: "f", operator, value }) as const;
  expect(availabilityOf([])).toBe("new-game");
  expect(availabilityOf([fact("=", 0), fact("<", 1)])).toBe("new-game");
  expect(availabilityOf([fact(">=", 1)])).toBe("story");
  expect(availabilityOf([{ _tag: "StoryPhase", phase: "default" }])).toBe("story");
  expect(availabilityOf([{ _tag: "EncounterPhase", first: true }])).toBe("story");
  expect(availabilityOf([{ _tag: "HiddenLayer", layer: "x.w2l" }])).toBe("story");
  expect(availabilityOf([{ _tag: "DisabledEncounter" }])).toBe("story");
});

test("a community's own default is the most neutral phase name, and a quest's name the least", () => {
  const story = (phase: string) => [{ _tag: "StoryPhase", phase } as const];
  expect(
    [
      "default",
      "Default",
      "keira_metz_default",
      "Work",
      "q504_default",
      "sq101_sex",
      "e3_baron_house",
    ].map((phase) => nameClass(story(phase))),
  ).toEqual([0, 0, 0, 1, 2, 2, 2]);
  expect(nameClass([{ _tag: "EncounterPhase", first: true }])).toBe(0);
  expect(nameClass([{ _tag: "EncounterPhase", phase: "after_fire", first: false }])).toBe(1);
  expect(nameClass([])).toBe(0);
});

test("an add-on's community file is the twin of the base file of the same name", () => {
  expect(
    communityFamily(
      "dlc/ep1/data/gameplay/community/shops_and_craftsmen/whitebridge/spawnsets/whitebridge_herbalist_01_ep1.w2comm",
    ),
  ).toBe(
    communityFamily(
      "gameplay/community/shops_and_craftsmen/novigrad/whitebridge/spawnsets/whitebridge_herbalist_01.w2comm",
    ),
  );
  expect(communityFamily("a/keira_metz.w2comm")).not.toBe(communityFamily("a/keira.w2comm"));
});

test("an unplaced community source whose file names worlds of several regions is held back; one of this region's world ships unresolved", () => {
  const game = openGame(gameRoot);
  try {
    const sources = readMerchantSources(game);
    const community = (worlds: ReadonlyArray<string>): CommunityMerchant => ({
      source: {
        _tag: "Community",
        bundle: "startup.bundle",
        depotPath: "gameplay/community/fixture_wanderer.w2comm",
        entry: 0,
        entity: 0,
      },
      template: LOST_TRADER,
      spawnTags: [],
      worlds,
      // No action names a world, so the phase falls back to the file's worlds; nothing places it.
      phases: [
        { names: ["default"], cached: undefined, spawnTags: [], quantity: undefined, slots: [] },
      ],
    });
    const resolve = (worlds: ReadonlyArray<string>) =>
      resolveMerchants(
        { id: data.manifest.id, worldDirs: ["fixture_land"] },
        {
          sources: { ...sources, communities: [community(worlds)] },
          encounters: [],
          places: createTagIndex(),
          layerPoints: new Map(),
          interiors: undefined,
          hidden: [],
        },
        { useString: () => undefined, useKey: () => undefined },
      );
    const spanning = resolve(["elsewhere", "fixture_land"]);
    expect(spanning.file.merchants).toEqual([]);
    expect(spanning.unplaced.map((source) => source.depotPath)).toEqual([
      "gameplay/community/fixture_wanderer.w2comm",
    ]);
    const local = resolve(["fixture_land"]);
    expect(local.unplaced).toEqual([]);
    expect(local.file.merchants.map(({ template, location }) => [template, location])).toEqual([
      [LOST_TRADER, { _tag: "Unresolved", reason: "no-position" }],
    ]);
  } finally {
    game.close();
  }
});
