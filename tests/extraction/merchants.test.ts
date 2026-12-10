import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { type Merchant, MerchantsFile } from "../../src/data/schema.ts";
import { openGame } from "../../tools/extract/game.ts";
import { isDefaultPhaseName, readMerchantSources } from "../../tools/extract/merchants.ts";
import { runExtract } from "../../tools/extract/run.ts";
import {
  HERBALIST,
  INNKEEPER,
  LOST_TRADER,
  PEDDLER,
  SCENE_VENDOR,
  SMITH,
  STALL_ARMORER,
  UNUSED_VENDOR,
} from "../../tools/fixtures/merchants.ts";
import { emptyDir, fixtureGame, loadAtlas, readJson, sourceRow } from "./helpers.ts";

const gameRoot = fixtureGame();
const out = emptyDir();
await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
const data = loadAtlas(out);
const file = Schema.decodeUnknownSync(MerchantsFile)(
  readJson(join(data.regionDir, data.manifest.files.merchants ?? "")),
);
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
      stock: ["_store__Fixture_Smith", "loot_include_crafting"],
      funds: "Rich",
      displayName: 9000700,
    });
    // No pin type, an empty loot name; no funds and no name stored.
    expect(sources.templates.get(PEDDLER)).toMatchObject({
      pinType: "Shopkeeper",
      stock: ["_store__Fixture_Peddler"],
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
    expect([...sources.inScenes]).toEqual([SCENE_VENDOR]);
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
    nameStringId: "9000700",
    craftsman: [{ type: "Smith", level: "Master" }],
    stock: ["_store__Fixture_Smith", "loot_include_crafting"],
    funds: "Rich",
    expansion: "base",
    location: {
      _tag: "ActionPoint",
      position: { x: 31, y: -50, z: 2 },
      tag: "fixture_smith_ap",
      schedule: "day",
    },
    conditions: [{ _tag: "EncounterPhase", phase: "market", atStart: true }],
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
        schedule: "day",
      },
      conditions: [
        { _tag: "EncounterPhase", phase: "after_fire", atStart: false },
        { _tag: "Fact", fact: "fixture_fire_done", operator: ">=", value: 1 },
      ],
      source: smith.source,
    },
  ]);
});

test("the armorer of an included tree is an arch master, sourced to the encounter and the tree", () => {
  expect(merchant("fixture-land/Archmaster/fixture_stall_armorer")).toMatchObject({
    craftsman: [{ type: "Armorer", level: "ArchMaster" }],
    funds: "Avg",
    location: { _tag: "ActionPoint", position: { x: 45, y: -55, z: 2 } },
    source: { definition: "stall", spawnTree: "fixtures/merchants/fixture_stalls.spawntree" },
  });
});

test("the herbalist's shop is inside the house, and the cellar of the other story phase is an alternative", () => {
  const herbalist = merchant("fixture-land/Herbalist/fixture_herbalist");
  expect(herbalist.interior).toEqual({
    instanceId: "B0000000-00000000-00000000-00000001",
    floorId: "B0000000-00000000-00000000-00000001.E0000000-00000000-00000000-00000002",
  });
  expect(herbalist.conditions).toEqual([
    { _tag: "StoryPhase", phase: "fixture_herbalist_default", atStart: true },
  ]);
  expect(herbalist.alternatives).toEqual([
    {
      location: {
        _tag: "ActionPoint",
        position: { x: -60, y: -40, z: 0 },
        tag: "fixture_herbalist_cellar_ap",
        schedule: "day",
      },
      conditions: [{ _tag: "StoryPhase", phase: "fixture_after_fire", atStart: false }],
      source: herbalist.source,
    },
  ]);
});

test("two entries of the innkeeper half a metre apart are one merchant with two phases", () => {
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
      conditions: [{ _tag: "StoryPhase", phase: "fixture_inn_late", atStart: false }],
      source: { ...innkeeper.source, entry: 3 },
    },
  ]);
});

test("the pin types name their strings, the innkeeper's by ID and the herbalist's by its own key", () => {
  expect(file.pinTypes).toEqual([
    { pinType: "Archmaster", nameStringId: "9000713" },
    { pinType: "Blacksmith", nameStringId: "9000712" },
    { pinType: "Herbalist", nameStringId: "9000714", descriptionStringId: "9000715" },
    { pinType: "Innkeeper", nameStringId: "175619", descriptionStringId: "9000711" },
    { pinType: "Shopkeeper", nameStringId: "9000710", descriptionStringId: "9000711" },
  ]);
  expect(data.strings.strings).toMatchObject({
    "175619": "Innkeeper",
    "9000702": "Fixture Herbalist",
  });
});

test("coverage counts the joined spawn, the scene-only and unused templates, and the unresolved trader", () => {
  expect(sourceRow(data.coverage, "merchants", "fixture-land")).toEqual({
    family: "merchants",
    region: "fixture-land",
    found: 7,
    emitted: 6,
    skipped: [{ reason: "same template at the same place as another spawn", count: 1 }],
  });
  expect(sourceRow(data.coverage, "merchant-phases", "fixture-land")).toMatchObject({
    found: 9,
    emitted: 9,
  });
  expect(sourceRow(data.coverage, "merchant-templates", undefined)).toEqual({
    family: "merchant-templates",
    found: 8,
    emitted: 6,
    skipped: [
      { reason: "in no encounter, community or scene", count: 1 },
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

test("a story phase named default, or ending in _default, is a community's default", () => {
  expect(
    [
      "default",
      "Default",
      "fixture_herbalist_default",
      "defaults",
      "default_after",
      "nodefault",
    ].map(isDefaultPhaseName),
  ).toEqual([true, true, true, false, false, false]);
});
