import { BANDIT, WOLF_LVL1, WOLF_LVL2 } from "./bestiary.ts";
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
export const QUEST_VENDOR = "fixtures/merchants/fixture_quest_vendor.w2ent";
const QUEST_SCENE = "fixtures/scenes/fixture_quest_haggle.w2scene";
export const UNUSED_VENDOR = "fixtures/merchants/fixture_unused_vendor.w2ent";
const STALLS_TREE = "fixtures/merchants/fixture_stalls.spawntree";

export const WILDS_LAYER = "levels/fixture_land/living_world/fixture_wilds/encounter.w2l";
export const MARKET_LAYER = "levels/fixture_land/living_world/fixture_market/encounter.w2l";
const ACTION_POINTS = "levels/fixture_land/living_world/fixture_market/actionpoints.w2l";
export const COMMUNITY = "gameplay/community/fixture_merchants.w2comm";
const ACTION_LAYER =
  "living_world\\fixture_market\\actionpoints;levels\\fixture_land\\fixture_land";
// A layer that an action names with no tags, and a layer of a world outside Fixture Land.
export const CELLAR = "levels/fixture_land/living_world/fixture_market/cellar.w2l";
const CELLAR_LAYER = "living_world\\fixture_market\\cellar;levels\\fixture_land\\fixture_land";
const FAR_LAYER = "quests\\far;levels\\other_land\\other_land";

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

// Encounter 1: the smith at stalls by day and in bed by night (`market`), in the ruins after a fact
// (`after_fire`). Encounter 14: the peddler, one unnamed phase, no action point, while a fact is 0.
function marketLayer(): Uint8Array {
  const imports: ReadonlyArray<FixtureImport> = [
    { path: SMITH, className: TEMPLATE_CLASS, flags: 0 },
    { path: PEDDLER, className: TEMPLATE_CLASS, flags: 0 },
    { path: STALLS_TREE, className: "CSpawnTree", flags: 0 },
  ];
  const at = { transform: { position: { x: 20, y: -60, z: 2 } } };
  const chunks: ReadonlyArray<FixtureChunk> = [
    /* 0 */ { className: "CLayer", properties: [] },
    /* 1 */ {
      className: "CEncounter",
      parent: 0,
      properties: [
        prop("tags", "TagList", ["fixture_market_encounter"]),
        prop("transform", "EngineTransform", at),
        prop("spawnTree", "ptr:ISpawnTreeBaseNode", { chunk: 3 }),
        prop("creatureDefinition", "array:2,0,ptr:CEncounterCreatureDefinition", handles([2])),
      ],
    },
    /* 2 */ definition(1, "smith", 0),
    /* 3 */ {
      className: "CSpawnTreeQuestNode",
      parent: 1,
      properties: [prop("spawnPhases", "array:2,0,ptr:CSpawnTreeQuestPhase", handles([4, 20]))],
    },
    /* 4 */ {
      className: "CSpawnTreeQuestPhase",
      parent: 3,
      properties: [
        prop("nodeName", "CName", "market"),
        prop("childNodes", "array:2,0,ptr:ISpawnTreeBaseNode", handles([5, 8, 13])),
      ],
    },
    /* 5 */ {
      className: "CSpawnTreeTimetableEntry",
      parent: 4,
      properties: [
        prop("entries", "array:2,0,ptr:ISpawnTreeBaseNode", handles([6])),
        prop("begin", "GameTime", gameTime(18000)),
        prop("end", "GameTime", gameTime(75600)),
      ],
    },
    /* 6 */ entry(5, "smith", [7]),
    /* 7 */ spawner(6, ["fixture_smith_ap"]),
    /* 8 */ {
      className: "CSpawnTreeTimetableEntry",
      parent: 4,
      properties: [
        prop("entries", "array:2,0,ptr:ISpawnTreeBaseNode", handles([9])),
        prop("begin", "GameTime", gameTime(75600)),
        prop("end", "GameTime", gameTime(18000)),
      ],
    },
    /* 9 */ entry(8, "smith", [10]),
    /* 10 */ {
      className: "CSpawnTreeInitializerSmartWorkAI",
      parent: 9,
      properties: [prop("ai", "ptr:CAIIdleRedefinitionParameters", { chunk: 11 })],
    },
    /* 11 */ {
      className: "CAINpcWorkIdle",
      properties: [prop("actionPointSelector", "ptr:IAIActionPointSelector", { chunk: 12 })],
    },
    /* 12 */ {
      className: "CSimpleActionPointSelector",
      properties: [prop("apTags", "array:2,0,CName", ["fixture_smith_bed"])],
    },
    /* 13 */ {
      className: "CSpawnTreeIncludeTreeNode",
      parent: 4,
      properties: [prop("spawnTree", "handle:CSpawnTree", { import: 2 })],
    },
    /* 14 */ {
      className: "CEncounter",
      parent: 0,
      properties: [
        prop("transform", "EngineTransform", at),
        prop("spawnTree", "ptr:ISpawnTreeBaseNode", { chunk: 16 }),
        prop("creatureDefinition", "array:2,0,ptr:CEncounterCreatureDefinition", handles([15])),
      ],
    },
    /* 15 */ definition(14, "peddler", 1),
    /* 16 */ {
      className: "CSpawnTreeQuestNode",
      parent: 14,
      properties: [prop("spawnPhases", "array:2,0,ptr:CSpawnTreeQuestPhase", handles([17]))],
    },
    /* 17 */ {
      className: "CSpawnTreeQuestPhase",
      parent: 16,
      properties: [prop("childNodes", "array:2,0,ptr:ISpawnTreeBaseNode", handles([18]))],
    },
    /* 18 */ {
      className: "CSpawnTreeConditionNode",
      parent: 17,
      properties: [
        prop("childNodes", "array:2,0,ptr:ISpawnTreeBaseNode", handles([19])),
        prop("conditions", "array:2,0,ptr:ISpawnCondition", handles([24])),
      ],
    },
    /* 19 */ entry(18, "peddler", []),
    /* 20 */ {
      className: "CSpawnTreeQuestPhase",
      parent: 3,
      properties: [
        prop("nodeName", "CName", "after_fire"),
        prop("childNodes", "array:2,0,ptr:ISpawnTreeBaseNode", handles([21])),
      ],
    },
    /* 21 */ {
      className: "CSpawnTreeConditionNode",
      parent: 20,
      properties: [
        prop("childNodes", "array:2,0,ptr:ISpawnTreeBaseNode", handles([23])),
        prop("conditions", "array:2,0,ptr:ISpawnCondition", handles([22])),
      ],
    },
    /* 22 */ factCondition("fixture_fire_done", 1, "EO_GreaterEqual"),
    /* 23 */ entry(21, "smith", [25]),
    /* 24 */ factCondition("fixture_peddler_gone", 0, "EO_Equal"),
    /* 25 */ spawner(23, ["fixture_smith_ruins_ap"]),
  ];
  return writeResource({ chunks, imports });
}

// Wolves of two templates and a bandit, out at night only, in a 200 m square trigger area.
function wildsLayer(): Uint8Array {
  const imports: ReadonlyArray<FixtureImport> = [WOLF_LVL1, WOLF_LVL2, BANDIT].map((path) => ({
    path,
    className: TEMPLATE_CLASS,
    flags: 0,
  }));
  const [x, y, z] = [120, -40, 3];
  const corners = [
    [x - 100, y - 100],
    [x + 100, y - 100],
    [x + 100, y + 100],
    [x - 100, y + 100],
  ].map(([cx, cy]) => vector(cx!, cy!, z));
  const limited = (chunk: FixtureChunk, limit: number): FixtureChunk => ({
    ...chunk,
    properties: [...chunk.properties, prop("totalSpawnLimit", "Uint32", limit)],
  });
  const chunks: ReadonlyArray<FixtureChunk> = [
    /* 0 */ { className: "CLayer", properties: [] },
    /* 1 */ {
      className: "CEncounter",
      parent: 0,
      properties: [
        prop("tags", "TagList", ["fixture_wolves"]),
        prop("transform", "EngineTransform", { transform: { position: { x, y, z } } }),
        prop("spawnTree", "ptr:ISpawnTreeBaseNode", { chunk: 5 }),
        prop(
          "creatureDefinition",
          "array:2,0,ptr:CEncounterCreatureDefinition",
          handles([2, 3, 4]),
        ),
      ],
    },
    /* 2 */ limited(definition(1, "wolf", 0), 4),
    /* 3 */ definition(1, "wolf_big", 1),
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
    /* 6 */ entry(5, "wolf", []),
    /* 7 */ entry(5, "wolf_big", [10]),
    /* 8 */ entry(5, "bandit", []),
    /* 9 */ {
      className: "CTriggerAreaComponent",
      parent: 1,
      properties: [
        prop("worldPoints", "array:2,0,Vector", corners),
        prop("boundingBox", "Box", {
          struct: [
            prop("Min", "Vector", vector(x - 100, y - 100, z - 10)),
            prop("Max", "Vector", vector(x + 100, y + 100, z + 10)),
          ],
        }),
      ],
    },
    // The big wolves' entry sets their level, as `mq7001`'s encounters do (encounterInitializers.ws).
    /* 10 */ {
      className: "ISpawnSetNPCLevelInitializer",
      properties: [prop("level", "Int32", 12)],
    },
  ];
  return writeResource({ chunks, imports });
}

// Condition chunks have no parent; only a handle reaches them, as in the game's files.
const factCondition = (fact: string, value: number, operator: string): FixtureChunk => ({
  className: "W3FactCondition",
  properties: [
    prop("fact", "String", fact),
    prop("factValue", "Int32", value),
    prop("operator", "EOperator", operator),
  ],
});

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

const actionPoint = (tag: string | undefined, [x, y, z]: Triple): FixtureEntity => ({
  className: "CActionPoint",
  ...(tag === undefined ? {} : { tags: [tag] }),
  transform: { position: { x, y, z } },
});

interface FixtureStoryPhase {
  readonly name: string;
  readonly timetable: string;
  readonly cached?: Triple;
}

interface FixtureTimetable {
  readonly name: string;
  readonly slots: ReadonlyArray<{
    readonly time?: number;
    readonly apTags: ReadonlyArray<string>;
    // The action's `<layer>;<world dir>\<world>`, the market's action point layer by default.
    readonly layer?: string;
  }>;
}

/** A `.w2comm` of merchant entries (one entity of `template` and its story phases) and timetables. */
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
                  slots.map(({ time, apTags, layer }) =>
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
                            struct([prop("layerName", "String", layer ?? ACTION_LAYER)]),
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

/** A quest phase that plays `scenePath`, as a scene block's import does. */
const questPhase = (scenePath: string): Uint8Array =>
  writeResource({
    imports: [{ path: scenePath, className: "CStoryScene", flags: 0 }],
    chunks: [{ className: "CQuestPhase", properties: [] }],
  });

const resource = (path: string, bytes: Uint8Array) => ({
  bundle: BUNDLE,
  path,
  compression: 1 as const,
  bytes,
});

// One stand-in per case of docs/data-sources.md, Merchants; the stock names are tables of the
// loot lane's fixture (tools/fixtures/loot.ts on the loot lane).
export const merchantsPart: FixturePart = {
  resources: [
    resource(
      SMITH,
      merchantTemplate({
        component: "W3CraftsmanComponent",
        pinType: "EMMPT_Blacksmith",
        craftsman: [["ECT_Smith", "ECL_Master"]],
        stock: ["_store__fixture_trader", "fixture_odds"],
        funds: "EInventoryFunds_Rich",
        displayName: 9000800,
      }),
    ),
    resource(
      STALL_ARMORER,
      merchantTemplate({
        component: "W3CraftsmanComponent",
        pinType: "EMMPT_Armorer",
        craftsman: [["ECT_Armorer", "ECL_Arch_Master"]],
        stock: ["fixture_treasure"],
        displayName: 9000801,
      }),
    ),
    resource(
      PEDDLER,
      merchantTemplate({
        component: "W3MerchantComponent",
        stock: ["_store__fixture_trader", ""],
        funds: "EInventoryFunds_Poor",
      }),
    ),
    resource(
      HERBALIST,
      merchantTemplate({
        component: "W3MerchantComponent",
        pinType: "EMMPT_Herbalist",
        stock: ["_herb__Fixture moss", "_herb__Fixture root"],
        displayName: 9000802,
      }),
    ),
    resource(
      INNKEEPER,
      merchantTemplate({
        component: "W3MerchantComponent",
        pinType: "EMMPT_Innkeeper",
        stock: ["fixture_coins"],
        displayName: 9000803,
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
    resource(QUEST_VENDOR, merchantTemplate({ component: "W3MerchantComponent", stock: [] })),
    resource(STALLS_TREE, stallsTree()),
    resource(MARKET_LAYER, marketLayer()),
    resource(WILDS_LAYER, wildsLayer()),
    resource(CELLAR, writeLayer([actionPoint(undefined, [-60, -40, 0])])),
    resource(
      ACTION_POINTS,
      writeLayer([
        actionPoint("fixture_smith_ap", [30, -50, 2]),
        actionPoint("fixture_smith_ap", [31, -50, 2]),
        actionPoint("fixture_smith_ap", [40, -50, 2]),
        actionPoint("fixture_smith_bed", [25, -70, 2]),
        actionPoint("fixture_stall_ap", [45, -55, 2]),
        actionPoint("fixture_herbalist_ap", [-100, -150, 21]),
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
              { name: "fixture_far_away", timetable: "far" },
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
          { name: "herbalist_cellar", slots: [{ apTags: [], layer: CELLAR_LAYER }] },
          { name: "far", slots: [{ apTags: ["fixture_far_ap"], layer: FAR_LAYER }] },
          { name: "lost", slots: [{ apTags: ["fixture_nowhere_ap"] }] },
        ],
        [HERBALIST, INNKEEPER, LOST_TRADER],
      ),
    ),
    resource("fixtures/scenes/fixture_haggle.w2scene", scene(SCENE_VENDOR)),
    resource(QUEST_SCENE, scene(QUEST_VENDOR)),
    resource("fixtures/quests/fixture_market.w2phase", questPhase(QUEST_SCENE)),
  ],
  textures: [],
  strings: [
    { id: 9000800, text: "Fixture Smith" },
    { id: 9000801, text: "Fixture Armorer" },
    { id: 9000802, text: "Fixture Herbalist" },
    { id: 9000803, text: "Fixture Innkeeper" },
    { id: 175619, text: "Innkeeper" },
    { id: 9000810, text: "Shopkeeper", key: "map_location_shopkeeper" },
    { id: 9000811, text: "Buys and sells goods.", key: "map_description_shopkeeper" },
    { id: 9000812, text: "Blacksmith", key: "map_location_blacksmith" },
    { id: 9000813, text: "Archmaster", key: "map_location_archmaster" },
    { id: 9000814, text: "Herbalist", key: "herbalist" },
    { id: 9000815, text: "Sells herbs and potions.", key: "map_description_alchemic" },
  ],
};
