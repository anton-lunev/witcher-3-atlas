import type { FixturePart } from "./build.ts";
import { type FixtureEntity, type Triple, writeLayer } from "./write-layer.ts";
import {
  type FixtureChunk,
  type FixtureImport,
  type FixtureProperty,
  type FixtureValue,
  optionalProp,
  prop,
  vector,
  writeResource,
} from "./write-resource.ts";

const BUNDLE = "startup.bundle";
const TEMPLATE_CLASS = "CEntityTemplate";

export const SMITH = "fixtures/merchants/fixture_smith.w2ent";
export const STALL_ARMORER = "fixtures/merchants/fixture_stall_armorer.w2ent";
export const PEDDLER = "fixtures/merchants/fixture_peddler.w2ent";
export const HERBALIST = "fixtures/merchants/fixture_herbalist.w2ent";
export const INNKEEPER = "fixtures/merchants/fixture_innkeeper.w2ent";
export const LOST_TRADER = "fixtures/merchants/fixture_lost_trader.w2ent";
export const SCENE_VENDOR = "fixtures/merchants/fixture_scene_vendor.w2ent";
export const UNUSED_VENDOR = "fixtures/merchants/fixture_unused_vendor.w2ent";
const STALLS_TREE = "fixtures/merchants/fixture_stalls.spawntree";

export const MARKET_LAYER = "levels/fixture_land/living_world/fixture_market/encounter.w2l";
const ACTION_POINTS = "levels/fixture_land/living_world/fixture_market/actionpoints.w2l";
export const COMMUNITY = "gameplay/community/fixture_merchants.w2comm";
const ACTION_LAYER =
  "living_world\\fixture_market\\actionpoints;levels\\fixture_land\\fixture_land";

const struct = (properties: ReadonlyArray<FixtureProperty>): FixtureValue => ({
  struct: properties,
});
const handles = (indices: ReadonlyArray<number>): FixtureValue =>
  indices.map((chunk) => ({ chunk }));
const gameTime = (seconds: number): FixtureValue => struct([prop("m_seconds", "Int32", seconds)]);

interface TemplateFixture {
  readonly component: "W3MerchantComponent" | "W3CraftsmanComponent";
  readonly pinType?: string;
  readonly craftsman?: ReadonlyArray<readonly [string, string]>;
  readonly stock: ReadonlyArray<string>;
  readonly funds?: string;
  readonly displayName?: number;
}

/** An NPC template: the entity object with its name, the merchant component, a loot parameter and an inventory. */
function merchantTemplate(template: TemplateFixture): Uint8Array {
  return writeResource({
    chunks: [
      {
        className: TEMPLATE_CLASS,
        properties: [prop("entityObject", "handle:CEntity", { chunk: 1 })],
      },
      {
        className: "W3MerchantNPC",
        parent: 0,
        properties: optionalProp(
          "displayName",
          "LocalizedString",
          template.displayName === undefined ? undefined : { stringId: template.displayName },
        ),
      },
      {
        className: template.component,
        parent: 1,
        properties: [
          ...optionalProp("mapPinType", "EMerchantMapPinType", template.pinType),
          ...optionalProp(
            "craftsmanData",
            "array:2,0,SCraftsman",
            template.craftsman?.map(([type, level]) =>
              struct([
                prop("type", "ECraftsmanType", type),
                prop("level", "ECraftsmanLevel", level),
              ]),
            ),
          ),
        ],
      },
      {
        className: "CR4LootParam",
        parent: 0,
        properties: [
          prop(
            "containers",
            "array:2,0,SR4LootNameProperty",
            template.stock.map((name) => struct([prop("name", "CName", name)])),
          ),
        ],
      },
      {
        className: "CInventoryComponent",
        parent: 1,
        properties: optionalProp("fundsType", "EInventoryFundsType", template.funds),
      },
    ],
  });
}

/** A spawner initializer whose action point tags are `tags`. */
const spawner = (parent: number, tags: ReadonlyArray<string>): FixtureChunk => ({
  className: "CSpawnTreeInitializerActionpointSpawner",
  parent,
  properties: [
    prop("spawner", "CSpawnTreeActionPointSpawner", struct([prop("tags", "TagList", tags)])),
  ],
});

const entry = (
  parent: number,
  definition: string,
  initializers: ReadonlyArray<number>,
): FixtureChunk => ({
  className: "CCreatureEntry",
  parent,
  properties: [
    prop("creatureDefinition", "CName", definition),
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

/**
 * The market encounter: phase `market` (the first) puts the smith at his stall by day (three
 * action points) and in bed by night (through an AI selector that no node parents), the peddler
 * with no action point, and includes the stalls tree; phase `after_fire`, under a fact condition,
 * puts the smith in the ruins.
 */
function marketLayer(): Uint8Array {
  const imports: ReadonlyArray<FixtureImport> = [
    { path: SMITH, className: TEMPLATE_CLASS, flags: 0 },
    { path: PEDDLER, className: TEMPLATE_CLASS, flags: 0 },
    { path: STALLS_TREE, className: "CSpawnTree", flags: 0 },
  ];
  const chunks: ReadonlyArray<FixtureChunk> = [
    /* 0 */ { className: "CLayer", properties: [] },
    /* 1 */ {
      className: "CEncounter",
      parent: 0,
      properties: [
        prop("tags", "TagList", ["fixture_market_encounter"]),
        prop("transform", "EngineTransform", { transform: { position: { x: 20, y: -60, z: 2 } } }),
        prop("spawnTree", "ptr:ISpawnTreeBaseNode", { chunk: 4 }),
        prop("creatureDefinition", "array:2,0,ptr:CEncounterCreatureDefinition", handles([2, 3])),
      ],
    },
    /* 2 */ definition(1, "smith", 0),
    /* 3 */ definition(1, "peddler", 1),
    /* 4 */ {
      className: "CSpawnTreeQuestNode",
      parent: 1,
      properties: [prop("spawnPhases", "array:2,0,ptr:CSpawnTreeQuestPhase", handles([5, 16]))],
    },
    /* 5 */ {
      className: "CSpawnTreeQuestPhase",
      parent: 4,
      properties: [
        prop("nodeName", "CName", "market"),
        prop("childNodes", "array:2,0,ptr:ISpawnTreeBaseNode", handles([6, 9, 14, 15])),
      ],
    },
    /* 6 */ {
      className: "CSpawnTreeTimetableEntry",
      parent: 5,
      properties: [
        prop("entries", "array:2,0,ptr:ISpawnTreeBaseNode", handles([7])),
        prop("begin", "GameTime", gameTime(18000)),
        prop("end", "GameTime", gameTime(75600)),
      ],
    },
    /* 7 */ entry(6, "smith", [8]),
    /* 8 */ spawner(7, ["fixture_smith_ap"]),
    /* 9 */ {
      className: "CSpawnTreeTimetableEntry",
      parent: 5,
      properties: [
        prop("entries", "array:2,0,ptr:ISpawnTreeBaseNode", handles([10])),
        prop("begin", "GameTime", gameTime(75600)),
        prop("end", "GameTime", gameTime(18000)),
      ],
    },
    /* 10 */ entry(9, "smith", [11]),
    /* 11 */ {
      className: "CSpawnTreeInitializerSmartWorkAI",
      parent: 10,
      properties: [prop("ai", "ptr:CAIIdleRedefinitionParameters", { chunk: 12 })],
    },
    /* 12 */ {
      className: "CAINpcWorkIdle",
      properties: [prop("actionPointSelector", "ptr:IAIActionPointSelector", { chunk: 13 })],
    },
    /* 13 */ {
      className: "CSimpleActionPointSelector",
      properties: [prop("apTags", "array:2,0,CName", ["fixture_smith_bed"])],
    },
    /* 14 */ entry(5, "peddler", []),
    /* 15 */ {
      className: "CSpawnTreeIncludeTreeNode",
      parent: 5,
      properties: [prop("spawnTree", "handle:CSpawnTree", { import: 2 })],
    },
    /* 16 */ {
      className: "CSpawnTreeQuestPhase",
      parent: 4,
      properties: [
        prop("nodeName", "CName", "after_fire"),
        prop("childNodes", "array:2,0,ptr:ISpawnTreeBaseNode", handles([17])),
      ],
    },
    /* 17 */ {
      className: "CSpawnTreeConditionNode",
      parent: 16,
      properties: [
        prop("nodeName", "CName", "fixture_fire_done"),
        prop("childNodes", "array:2,0,ptr:ISpawnTreeBaseNode", handles([19])),
        prop("conditions", "array:2,0,ptr:ISpawnCondition", handles([18])),
      ],
    },
    /* 18 */ {
      className: "W3FactCondition",
      properties: [
        prop("fact", "String", "fixture_fire_done"),
        prop("factValue", "Int32", 1),
        prop("operator", "EOperator", "EO_GreaterEqual"),
      ],
    },
    /* 19 */ entry(17, "smith", [20]),
    /* 20 */ spawner(19, ["fixture_smith_ruins_ap"]),
  ];
  return writeResource({ chunks, imports });
}

/** The stalls tree: it defines the stall armorer itself and puts it at its stall. */
const stallsTree = (): Uint8Array =>
  writeResource({
    imports: [{ path: STALL_ARMORER, className: TEMPLATE_CLASS, flags: 0 }],
    chunks: [
      {
        className: "CSpawnTree",
        properties: [
          prop("rootNode", "ptr:ISpawnTreeBaseNode", { chunk: 1 }),
          prop("creatureDefinition", "array:2,0,ptr:CEncounterCreatureDefinition", handles([2])),
        ],
      },
      entry(0, "stall", [3]),
      definition(0, "stall", 0),
      spawner(1, ["fixture_stall_ap"]),
    ],
  });

const actionPoint = (tag: string, [x, y, z]: Triple): FixtureEntity => ({
  className: "CActionPoint",
  tags: [tag],
  transform: { position: { x, y, z } },
});

interface FixtureStoryPhase {
  readonly name: string;
  readonly timetable: string;
  readonly cached?: Triple;
}

interface FixtureTimetable {
  readonly name: string;
  readonly slots: ReadonlyArray<{ readonly time?: number; readonly apTags: ReadonlyArray<string> }>;
}

/** A `.w2comm` of merchant entries, each one entity of `template` and its story phases, and the timetables. */
function merchantCommunity(
  entries: ReadonlyArray<{
    readonly template: number;
    readonly phases: ReadonlyArray<FixtureStoryPhase>;
  }>,
  timetables: ReadonlyArray<FixtureTimetable>,
  imports: ReadonlyArray<string>,
): Uint8Array {
  return writeResource({
    imports: imports.map((path) => ({ path, className: TEMPLATE_CLASS, flags: 0 })),
    chunks: [
      {
        className: "CCommunity",
        properties: [
          prop(
            "communityTable",
            "array:2,0,CSTableEntry",
            entries.map(({ template, phases }) =>
              struct([
                prop("entities", "array:2,0,CSEntitiesEntry", [
                  struct([prop("entityTemplate", "soft:CEntityTemplate", { import: template })]),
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
                      prop("timetableName", "CName", phase.timetable),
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
            timetables.map(({ name, slots }) =>
              struct([
                prop("name", "CName", name),
                prop(
                  "actionCategies",
                  "array:2,0,CSStoryPhaseTimetableActionEntry",
                  slots.map(({ time, apTags }) =>
                    struct([
                      ...optionalProp(
                        "time",
                        "GameTime",
                        time === undefined ? undefined : gameTime(time),
                      ),
                      prop("actions", "array:2,0,CSStoryPhaseTimetableACategoriesTimetableEntry", [
                        struct([
                          prop(
                            "layerName",
                            "CLayerName",
                            struct([prop("layerName", "String", ACTION_LAYER)]),
                          ),
                          prop(
                            "actionCategories",
                            "array:2,0,CSStoryPhaseTimetableACategoriesEntry",
                            [
                              struct([
                                prop("name", "CName", "work"),
                                prop("apTags", "array:2,0,CName", apTags),
                              ]),
                            ],
                          ),
                        ]),
                      ]),
                    ]),
                  ),
                ),
              ]),
            ),
          ),
        ],
      },
    ],
  });
}

/** A scene that names `template`, as a scene's import table does. */
const scene = (template: string): Uint8Array =>
  writeResource({
    imports: [{ path: template, className: TEMPLATE_CLASS, flags: 0 }],
    chunks: [{ className: "CStoryScene", properties: [] }],
  });

const resource = (path: string, bytes: Uint8Array) => ({
  bundle: BUNDLE,
  path,
  compression: 1 as const,
  bytes,
});

/**
 * The merchants of Fixture Land, one stand-in for each case of `docs/data-sources.md`, section
 * Merchants: a master smith at an action point by day, in bed by night and in the ruins after a
 * fact; an arch master armorer from an included spawn tree; a peddler with no action point
 * (encounter area); a herbalist indoors in the house, who moves to a cellar in another story
 * phase; an innkeeper with a cached position, whose second entry half a metre away is the same
 * merchant in another phase; a trader whose action point is placed nowhere (unresolved); a vendor
 * named only by a scene; and one named nowhere. With the names of the vendors and pin types.
 */
export const merchantsPart: FixturePart = {
  resources: [
    resource(
      SMITH,
      merchantTemplate({
        component: "W3CraftsmanComponent",
        pinType: "EMMPT_Blacksmith",
        craftsman: [["ECT_Smith", "ECL_Master"]],
        stock: ["_store__Fixture_Smith", "loot_include_crafting"],
        funds: "EInventoryFunds_Rich",
        displayName: 9000700,
      }),
    ),
    resource(
      STALL_ARMORER,
      merchantTemplate({
        component: "W3CraftsmanComponent",
        pinType: "EMMPT_Armorer",
        craftsman: [["ECT_Armorer", "ECL_Arch_Master"]],
        stock: ["_store__Fixture_Armorer"],
        displayName: 9000701,
      }),
    ),
    resource(
      PEDDLER,
      merchantTemplate({
        component: "W3MerchantComponent",
        stock: ["_store__Fixture_Peddler", ""],
        funds: "EInventoryFunds_Poor",
      }),
    ),
    resource(
      HERBALIST,
      merchantTemplate({
        component: "W3MerchantComponent",
        pinType: "EMMPT_Herbalist",
        stock: ["_store__Fixture_Herbalist"],
        displayName: 9000702,
      }),
    ),
    resource(
      INNKEEPER,
      merchantTemplate({
        component: "W3MerchantComponent",
        pinType: "EMMPT_Innkeeper",
        stock: ["_store__Fixture_Inn"],
        displayName: 9000703,
      }),
    ),
    resource(
      LOST_TRADER,
      merchantTemplate({
        component: "W3MerchantComponent",
        pinType: "EMMPT_Shopkeeper",
        stock: [],
      }),
    ),
    resource(SCENE_VENDOR, merchantTemplate({ component: "W3MerchantComponent", stock: [] })),
    resource(UNUSED_VENDOR, merchantTemplate({ component: "W3MerchantComponent", stock: [] })),
    resource(STALLS_TREE, stallsTree()),
    resource(MARKET_LAYER, marketLayer()),
    resource(
      ACTION_POINTS,
      writeLayer([
        actionPoint("fixture_smith_ap", [30, -50, 2]),
        actionPoint("fixture_smith_ap", [31, -50, 2]),
        actionPoint("fixture_smith_ap", [40, -50, 2]),
        actionPoint("fixture_smith_bed", [25, -70, 2]),
        actionPoint("fixture_stall_ap", [45, -55, 2]),
        actionPoint("fixture_herbalist_ap", [-100, -150, 21]),
        actionPoint("fixture_herbalist_cellar_ap", [-60, -40, 0]),
        actionPoint("fixture_smith_ruins_ap", [35, -80, 1]),
      ]),
    ),
    resource(
      COMMUNITY,
      merchantCommunity(
        [
          {
            template: 0,
            phases: [
              { name: "fixture_herbalist_default", timetable: "herbalist_shop" },
              { name: "fixture_after_fire", timetable: "herbalist_cellar" },
            ],
          },
          {
            template: 1,
            phases: [
              { name: "fixture_inn_open", timetable: "herbalist_shop", cached: [60, -40, 2] },
            ],
          },
          { template: 2, phases: [{ name: "default", timetable: "lost" }] },
          {
            template: 1,
            phases: [
              { name: "fixture_inn_late", timetable: "herbalist_shop", cached: [60.5, -40, 2] },
            ],
          },
        ],
        [
          {
            name: "herbalist_shop",
            slots: [
              { time: 21600, apTags: ["fixture_herbalist_ap"] },
              { time: 72000, apTags: ["fixture_herbalist_bed_ap"] },
            ],
          },
          { name: "herbalist_cellar", slots: [{ apTags: ["fixture_herbalist_cellar_ap"] }] },
          { name: "lost", slots: [{ apTags: ["fixture_nowhere_ap"] }] },
        ],
        [HERBALIST, INNKEEPER, LOST_TRADER],
      ),
    ),
    resource("fixtures/scenes/fixture_haggle.w2scene", scene(SCENE_VENDOR)),
  ],
  textures: [],
  strings: [
    { id: 9000700, text: "Fixture Smith" },
    { id: 9000701, text: "Fixture Armorer" },
    { id: 9000702, text: "Fixture Herbalist" },
    { id: 9000703, text: "Fixture Innkeeper" },
    { id: 175619, text: "Innkeeper" },
    { id: 9000710, text: "Shopkeeper", key: "map_location_shopkeeper" },
    { id: 9000711, text: "Buys and sells goods.", key: "map_description_shopkeeper" },
    { id: 9000712, text: "Blacksmith", key: "map_location_blacksmith" },
    { id: 9000713, text: "Archmaster", key: "map_location_archmaster" },
    { id: 9000714, text: "Herbalist", key: "herbalist" },
    { id: 9000715, text: "Sells herbs and potions.", key: "map_description_alchemic" },
  ],
};
