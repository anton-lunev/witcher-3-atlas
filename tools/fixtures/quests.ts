import { QUEST_LEVELS_FILE, QUEST_MOUNTER_CLASS } from "../extract/quest-levels.ts";
import { QUEST_PINS_CLASS } from "../extract/quests.ts";
import { FAMILY_GUID, HOUND_GUID } from "./bestiary.ts";
import type { FixturePart } from "./build.ts";
import { SHARED_SCENE, THANKS_SCENE } from "./quest-givers.ts";
import { flatPicture, roomEntity } from "./interiors.ts";
import { pinRecord } from "./pins.ts";
import { DLC_DEFINITION_CLASS, pinFile, pinsMounter } from "./regions.ts";
import { type Triple, writeLayer } from "./write-layer.ts";
import {
  type FixtureChunk,
  type FixtureProperty,
  type FixtureValue,
  optionalProp,
  prop,
  vector,
  writeResource,
} from "./write-resource.ts";

const STARTUP = "startup.bundle";
const WORLD = "levels/fixture_land/fixture_land.w2w";
const QUEST_PINS = "dlc/fixturequests/data/game/hub_pins/fixture_land.w2em";
const VAULT = "fixture_quest_vault";

/** One `CJournalQuestMapPin`: its stored `mapPinID`, `radius` and `enabledAtStartup`. */
interface FixtureMapPin {
  readonly tag?: string;
  readonly radius?: number;
  readonly enabledAtStartup?: boolean;
}

/** One `CJournalQuestObjective`; `n` is the last hex digit of its GUID. */
interface FixtureObjective {
  readonly n: string;
  readonly title: number;
  readonly count?: number;
  readonly mutuallyExclusive?: boolean;
  readonly world?: number;
  readonly pins?: ReadonlyArray<FixtureMapPin>;
}

/** One `CJournalQuest`; `n` is the last digit of its GUID, each phase a list of objectives. */
interface FixtureQuest {
  readonly n: number;
  readonly title: number;
  readonly type?: string;
  readonly contentType?: string;
  readonly world?: number;
  readonly baseName?: string;
  /** The description entries as stored: each its `order` and string ID. */
  readonly descriptions?: ReadonlyArray<readonly [order: number, stringId: number]>;
  readonly phases: ReadonlyArray<ReadonlyArray<FixtureObjective>>;
  // The bestiary entry a contract hunts: the GUIDs of its `huntingQuestPath`.
  readonly hunts?: ReadonlyArray<string>;
}

/** A journal entry: a chunk of `className` with `properties`, whose `children` are its child entries. */
interface JournalEntry {
  readonly className: string;
  readonly properties: ReadonlyArray<FixtureProperty>;
  readonly children?: ReadonlyArray<JournalEntry>;
  // A `CJournalPath` chain stored after the children, outermost GUID first (`huntingQuestPath`).
  readonly path?: { readonly field: string; readonly guids: ReadonlyArray<string> };
}

const guid = (value: string): FixtureProperty => prop("guid", "CGUID", value);
const title = (stringId: number): FixtureProperty => prop("title", "LocalizedString", { stringId });

/**
 * A `.journal`: chunk 0 is the `CJournalResource` whose `entry` points at
 * chunk 1, the root entry; then the entries in tree order. An entry's
 * `children` point at the chunks of its child entries, whose parent is the entry.
 */
function writeJournal(root: JournalEntry): Uint8Array {
  const chunks: Array<FixtureChunk> = [
    {
      className: "CJournalResource",
      properties: [prop("entry", "handle:CJournalBase", { chunk: 1 })],
    },
  ];
  const add = (
    { className, properties, children = [], path }: JournalEntry,
    parent: number,
  ): number => {
    const index = chunks.length;
    // Held until the children have their chunk indexes.
    chunks.push({ className, parent, properties: [] });
    const pointers: ReadonlyArray<FixtureValue> = children.map((child) => ({
      chunk: add(child, index),
    }));
    const pathAt = chunks.length;
    (path?.guids ?? []).forEach((value, at, guids) => {
      chunks.push({
        className: "CJournalPath",
        parent: at === 0 ? index : pathAt + at - 1,
        properties: [
          guid(value),
          ...(at === guids.length - 1
            ? []
            : [prop("child", "handle:CJournalPath", { chunk: pathAt + at + 1 })]),
        ],
      });
    });
    chunks[index] = {
      className,
      parent,
      properties: [
        ...properties,
        ...(path === undefined ? [] : [prop(path.field, "handle:CJournalPath", { chunk: pathAt })]),
        ...(pointers.length === 0
          ? []
          : [prop("children", "array:2,0,ptr:CJournalContainerEntry", pointers)]),
      ],
    };
    return index;
  };
  add(root, 0);
  return writeResource({ chunks });
}

const mapPin = ({ tag, radius, enabledAtStartup }: FixtureMapPin): JournalEntry => ({
  className: "CJournalQuestMapPin",
  properties: [
    ...optionalProp("mapPinID", "CName", tag),
    ...optionalProp("radius", "Float", radius),
    ...optionalProp("enabledAtStartup", "Bool", enabledAtStartup),
  ],
});

const objective = (spec: FixtureObjective): JournalEntry => ({
  className: "CJournalQuestObjective",
  properties: [
    guid(`B0000000-00000000-00000000-0000000${spec.n}`),
    title(spec.title),
    ...optionalProp("count", "Uint32", spec.count),
    ...optionalProp("mutuallyExclusive", "Bool", spec.mutuallyExclusive),
    ...optionalProp("world", "Uint32", spec.world),
  ],
  children: (spec.pins ?? []).map(mapPin),
});

/** A quest journal: the quest, its description group, then its phases. */
const questJournal = (spec: FixtureQuest): Uint8Array =>
  writeJournal({
    className: "CJournalQuest",
    properties: [
      guid(`A0000000-00000000-00000000-0000000${spec.n}`),
      title(spec.title),
      ...optionalProp("type", "eQuestType", spec.type),
      ...optionalProp("contentType", "EJournalContentType", spec.contentType),
      ...optionalProp("world", "Uint32", spec.world),
      ...optionalProp("baseName", "String", spec.baseName),
    ],
    ...(spec.hunts === undefined ? {} : { path: { field: "huntingQuestPath", guids: spec.hunts } }),
    children: [
      {
        className: "CJournalQuestDescriptionGroup",
        properties: [],
        children: (spec.descriptions ?? []).map(([order, stringId]) => ({
          className: "CJournalQuestDescriptionEntry",
          properties: [
            prop("order", "Uint32", order),
            prop("description", "LocalizedString", { stringId }),
          ],
        })),
      },
      ...spec.phases.map((phase): JournalEntry => ({
        className: "CJournalQuestPhase",
        properties: [],
        children: phase.map(objective),
      })),
    ],
  });

const errand = questJournal({
  n: 1,
  title: 9000400,
  type: "Side",
  world: 1,
  baseName: "fixture_errand",
  // Stored out of order: the journal sorts them by `order`.
  descriptions: [
    [2, 9000418],
    [1, 9000417],
  ],
  phases: [
    [
      { n: "1", title: 9000401, pins: [{ tag: "fq_board" }] },
      { n: "2", title: 9000402, count: 3, pins: [{ tag: "fq_orchard", radius: 25 }] },
    ],
    [
      { n: "3", title: 9000403, mutuallyExclusive: true, pins: [{ tag: "fq_miller" }] },
      { n: "4", title: 9000404, mutuallyExclusive: true, pins: [{ tag: "fq_baker" }] },
    ],
    [
      { n: "5", title: 9000405, pins: [{ tag: "fq_strongbox" }] },
      { n: "6", title: 9000406 },
      { n: "7", title: 9000407, pins: [{ tag: "fq_courier" }] },
      { n: "8", title: 9000408, pins: [{ tag: "fq_trader" }] },
      { n: "9", title: 9000409, pins: [{ tag: "fq_door", enabledAtStartup: false }] },
      { n: "A", title: 9000410, world: 3, pins: [{ tag: "fq_outpost" }] },
      {
        n: "B",
        title: 9000411,
        pins: [{ tag: "fq_ferry" }, { tag: "fq_nowhere" }, {}, { tag: "fq_roaster" }],
      },
      { n: "C", title: 9000598, pins: [{ tag: "fq_board" }] },
    ],
    [{ n: "D", title: 9000597 }],
  ],
});

const contract = questJournal({
  n: 2,
  title: 9000413,
  type: "MonsterHunt",
  contentType: "EJCT_EP1",
  world: 1,
  baseName: "fixture_contract",
  hunts: [FAMILY_GUID, HOUND_GUID],
  descriptions: [[0, 9000419]],
  phases: [[{ n: "1", title: 9000414, pins: [{ tag: "fq_tracks", radius: 12 }] }]],
});

const wideWorld = questJournal({
  n: 3,
  title: 9000415,
  baseName: "fixture_wide_world",
  descriptions: [[0, 0]],
  phases: [[{ n: "E", title: 9000416 }]],
});

const debug = questJournal({
  n: 4,
  title: 9000599,
  type: "TreasureHunt",
  world: 1,
  phases: [[{ n: "F", title: 9000598 }]],
});

const group = writeJournal({
  className: "CJournalQuestGroup",
  properties: [guid("A0000000-00000000-00000000-000000FF")],
});

const taggedLayer = (
  entities: ReadonlyArray<readonly [string, Triple?, ReadonlyArray<Triple>?]>,
): Uint8Array =>
  writeLayer(
    entities.map(([tag, position, triggerArea]) => ({
      className: "CGameplayEntity",
      tags: [tag],
      ...(position === undefined
        ? {}
        : { transform: { position: { x: position[0], y: position[1], z: position[2] } } }),
      ...(triggerArea === undefined ? {} : { triggerArea }),
    })),
  );

/** One `communityTable` element: the spawn tags of its one entity and the cached position of each story phase, or none. */
interface FixtureSpawn {
  readonly tags: ReadonlyArray<string>;
  readonly phases: ReadonlyArray<Triple | undefined>;
}

/** A `.w2comm`: one `CCommunity` with `spawns` and one timetable whose actions name the layers `layerNames`. */
function community(
  spawns: ReadonlyArray<FixtureSpawn>,
  layerNames: ReadonlyArray<string>,
): Uint8Array {
  const struct = (properties: ReadonlyArray<FixtureProperty>): FixtureValue => ({
    struct: properties,
  });
  const table = spawns.map(({ tags, phases }) =>
    struct([
      prop("entities", "array:2,0,CSEntitiesEntry", [
        struct([prop("entitySpawnTags", "TagList", tags)]),
      ]),
      prop(
        "storyPhases",
        "array:2,0,CSStoryPhaseEntry",
        phases.map((position) =>
          struct(
            position === undefined
              ? []
              : [prop("cachedMapPinPosition", "Vector", vector(...position))],
          ),
        ),
      ),
    ]),
  );
  const actions = layerNames.map((name) =>
    struct([prop("layerName", "CLayerName", struct([prop("layerName", "String", name)]))]),
  );
  return writeResource({
    chunks: [
      {
        className: "CCommunity",
        properties: [
          prop("communityTable", "array:2,0,CSTableEntry", table),
          ...(actions.length === 0
            ? []
            : [
                prop("storyPhaseTimetable", "array:2,0,CSStoryPhaseTimetableEntry", [
                  struct([
                    prop("name", "CName", "fixture_timetable"),
                    prop("actionCategies", "array:2,0,CSStoryPhaseTimetableActionEntry", [
                      struct([
                        prop(
                          "actions",
                          "array:2,0,CSStoryPhaseTimetableACategoriesTimetableEntry",
                          actions,
                        ),
                      ]),
                    ]),
                  ]),
                ]),
              ]),
        ],
      },
    ],
  });
}

/**
 * The roaster's `.w2comm`: one entity of a template, spawned as `fq_roaster`,
 * with a phase at home and one at the mill, each a timetable that sends it to
 * an action point tag.
 */
const roasterCommunity = (() => {
  const struct = (properties: ReadonlyArray<FixtureProperty>): FixtureValue => ({
    struct: properties,
  });
  const phase = (name: string, timetable: string) =>
    struct([
      prop("storyPhaseName", "CSStoryPhaseNames", struct([prop("tags", "TagList", [name])])),
      prop("timetableName", "CName", timetable),
    ]);
  const timetable = (name: string, apTag: string) =>
    struct([
      prop("name", "CName", name),
      prop("actionCategies", "array:2,0,CSStoryPhaseTimetableActionEntry", [
        struct([
          prop("actions", "array:2,0,CSStoryPhaseTimetableACategoriesTimetableEntry", [
            struct([
              prop(
                "layerName",
                "CLayerName",
                struct([
                  prop("layerName", "String", "quests\\roaster;levels\\fixture_land\\fixture_land"),
                ]),
              ),
              prop("actionCategories", "array:2,0,CSStoryPhaseTimetableACategoriesEntry", [
                struct([prop("name", "CName", "work"), prop("apTags", "array:2,0,CName", [apTag])]),
              ]),
            ]),
          ]),
        ]),
      ]),
    ]);
  return writeResource({
    imports: [
      { path: "fixtures/quests/fixture_roaster.w2ent", className: "CEntityTemplate", flags: 0 },
    ],
    chunks: [
      {
        className: "CCommunity",
        properties: [
          prop("communityTable", "array:2,0,CSTableEntry", [
            struct([
              prop("entities", "array:2,0,CSEntitiesEntry", [
                struct([
                  prop("entityTemplate", "soft:CEntityTemplate", { import: 0 }),
                  prop("entitySpawnTags", "TagList", ["fq_roaster"]),
                ]),
              ]),
              prop("storyPhases", "array:2,0,CSStoryPhaseEntry", [
                phase("fq_default", "roaster_home"),
                phase("fq_at_mill", "roaster_mill"),
              ]),
            ]),
          ]),
          prop("storyPhaseTimetable", "array:2,0,CSStoryPhaseTimetableEntry", [
            timetable("roaster_home", "fq_roaster_home_ap"),
            timetable("roaster_mill", "fq_roaster_mill_ap"),
          ]),
        ],
      },
    ],
  });
})();

/** One `SQuestMapPinInfo` record with one position. */
const questPin = (tag: string, type: string, [x, y, z]: Triple, radius: number): FixtureValue => ({
  struct: [
    prop("tag", "CName", tag),
    prop("type", "CName", type),
    prop("radius", "Float", radius),
    prop("positions", "array:2,0,Vector", [vector(x, y, z)]),
  ],
});

const cookedQuestPins = writeResource({
  chunks: [
    {
      className: QUEST_PINS_CLASS,
      properties: [
        prop("mappinsInfo", "array:2,0,SQuestMapPinInfo", [
          questPin("fq_tracks", "MonsterQuest", [130, -140, 3], 9),
          questPin("fq_orchard", "SideQuest", [0.5, 0.5, 0.5], 99),
        ]),
      ],
    },
  ],
});

const Q1 = "A0000000-00000000-00000000-00000001";
const Q2 = "A0000000-00000000-00000000-00000002";

/** One `QuestScriptParam`: its `name` and its value, a variant of `type`. */
export const param = (name: string, type: string, value: FixtureValue): FixtureValue => ({
  struct: [prop("name", "CName", name), prop("value", "CVariant", { variant: { type, value } })],
});

export const scriptBlock = (
  parent: number,
  functionName: string,
  parameters: ReadonlyArray<FixtureValue>,
): FixtureChunk => ({
  className: "CQuestScriptBlock",
  parent,
  properties: [
    prop("functionName", "CName", functionName),
    prop("parameters", "array:2,0,QuestScriptParam", parameters),
  ],
});

/** `EnableDynamicMappin(tag, enable, type)`. */
export const dynamicMappin = (
  parent: number,
  tag: string,
  enable: boolean,
  type: string,
): FixtureChunk =>
  scriptBlock(parent, "EnableDynamicMappin", [
    param("tag", "CName", tag),
    param("enable", "Bool", enable),
    param("type", "EDM_MappinType", type),
  ]);

/** `AddErrandsToTheNoticeBoard('fq_board', errands)` with one errand of `errand`'s stored fields. */
const boardErrand = (
  parent: number,
  errand: {
    readonly key?: string;
    readonly fact?: string;
    readonly fluff?: boolean;
    readonly added?: string;
  },
): FixtureChunk =>
  scriptBlock(parent, "AddErrandsToTheNoticeBoard", [
    param("boardTag", "CName", "fq_board"),
    param("errandDetails", "array:2,0,ErrandDetailsList", [
      {
        struct: [
          ...optionalProp("errandStringKey", "String", errand.key),
          ...optionalProp("newQuestFact", "String", errand.fact),
          ...optionalProp("displayAsFluff", "Bool", errand.fluff),
          ...optionalProp("addedItemName", "CName", errand.added),
        ],
      },
    ]),
  ]);

const graphBlocks = (blocks: ReadonlyArray<number>): FixtureProperty =>
  prop(
    "graphBlocks",
    "array:2,0,ptr:CGraphBlock",
    blocks.map((chunk) => ({ chunk })),
  );

/** A `CJournalPath` with `guid`, and `child` when given. */
export const journalPath = (parent: number, value: string, child?: number): FixtureChunk => ({
  className: "CJournalPath",
  parent,
  properties: [
    guid(value),
    ...optionalProp(
      "child",
      "ptr:CJournalPath",
      child === undefined ? undefined : { chunk: child },
    ),
  ],
});

export const journalBlock = (parent: number, path: number): FixtureChunk => ({
  className: "CJournalQuestBlock",
  parent,
  properties: [prop("questEntry", "ptr:CJournalPath", { chunk: path })],
});

/** A block's `cachedConnections`: one output socket to each target chunk's input socket. */
export const connections = (
  targets: ReadonlyArray<readonly [chunk: number, socket: string]>,
): FixtureProperty =>
  prop("cachedConnections", "array:2,0,SCachedConnections", [
    {
      struct: [
        prop("socketId", "CName", "Out"),
        prop(
          "blocks",
          "array:2,0,SBlockDesc",
          targets.map(([chunk, socket]) => ({
            struct: [
              prop("ock", "ptr:CQuestGraphBlock", { chunk }),
              prop("putName", "CName", socket),
            ],
          })),
        ),
      ],
    },
  ]);

const ROASTER_COMMUNITY = "gameplay/community/fixture_roaster.w2comm";
const PLAYED_GRAPH = "gameplay/quests/fixture_played.w2phase";

/**
 * Quest 1's errand board, two fluff and disabled blocks, and a phase whose own
 * graph holds more markers; before the roaster's marker a phase setter
 * activates its community's `fq_at_mill` phase, and a phase block plays a
 * graph that refers to no quest.
 */
const errandGraph = writeResource({
  imports: [
    { path: ROASTER_COMMUNITY, className: "CCommunity", flags: 0 },
    { path: PLAYED_GRAPH, className: "CQuestPhase", flags: 0 },
    { path: THANKS_SCENE, className: "CStoryScene", flags: 0 },
    { path: SHARED_SCENE, className: "CStoryScene", flags: 0 },
  ],
  chunks: [
    { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
    { className: "CQuestGraph", parent: 0, properties: [graphBlocks([2, 5, 6, 7, 8])] },
    journalBlock(1, 3),
    journalPath(2, Q1, 4),
    journalPath(3, "B0000000-00000000-00000000-00000001"),
    boardErrand(1, { key: "fixture_errand", fact: "fixture_errand_taken" }),
    boardErrand(1, { key: "fixture_gossip", fluff: true }),
    dynamicMappin(1, "fq_miller", false, "EDM_QuestAvailable"),
    { className: "CQuestPhaseBlock", parent: 1, properties: [] },
    { className: "CQuestGraph", parent: 8, properties: [graphBlocks([10, 11, 12])] },
    dynamicMappin(9, "fq_roaster", true, "EDM_QuestAvailable"),
    dynamicMappin(9, "fq_baker", true, "EDM_FixtureOther"),
    boardErrand(9, { fact: "fixture_errand_again" }),
    {
      className: "CQuestPhaseBlock",
      parent: 1,
      properties: [prop("phase", "soft:CQuestPhase", { import: 1 })],
    },
    {
      className: "CQuestStoryPhaseSetterBlock",
      parent: 9,
      properties: [
        connections([[10, "In"]]),
        prop("spawnsets", "array:2,0,ptr:IQuestSpawnsetAction", [{ chunk: 15 }]),
      ],
    },
    {
      className: "CActivateStoryPhase",
      parent: 14,
      properties: [
        prop("spawnset", "soft:CCommunity", { import: 0 }),
        prop("phase", "CName", "fq_at_mill"),
      ],
    },
    // Quest 1 alone checks for the letter, so the seal's quest is quest 1.
    { className: "CQCHasItem", parent: 1, properties: [prop("itemName", "CName", "Fixture Seal")] },
    // Quest 1's reward, whose definition gives the trophy (tools/fixtures/loot.ts).
    {
      className: "CQuestRewardBlock",
      parent: 1,
      properties: [prop("rewardName", "CName", "fixture_errand_reward")],
    },
    // Quest 1 hands over the medal its scene's reward also gives, puts a lantern in the strongbox
    // and a notice on the board, and plays the scene that gives the ring (tools/fixtures/quest-givers.ts).
    scriptBlock(1, "AddItemQuest", [
      param("targetTag", "CName", "PLAYER"),
      param("itemName", "CName", "Fixture Medal"),
      param("quantity", "Int32", 1),
    ]),
    scriptBlock(1, "AddItemQuest", [
      param("targetTag", "CName", "fq_strongbox"),
      param("itemName", "CName", "Fixture Lantern"),
    ]),
    // Arms a bandit with a halberd no bandit ever drops (tools/fixtures/inventories.ts).
    scriptBlock(1, "AddItemQuest", [
      param("targetTag", "CName", "fq_bandit"),
      param("itemName", "CName", "Fixture Halberd"),
    ]),
    boardErrand(1, { key: "fixture_notice", added: "Fixture Notice" }),
    {
      className: "CQuestSceneBlock",
      parent: 1,
      properties: [prop("scene", "soft:CStoryScene", { import: 2 })],
    },
    {
      className: "CQuestSceneBlock",
      parent: 1,
      properties: [prop("scene", "soft:CStoryScene", { import: 3 })],
    },
    // Geralt hands the miller a pebble: no give.
    scriptBlock(1, "TransferItemQuest", [
      param("sourceTag", "CName", "PLAYER"),
      param("targetTag", "CName", "fq_miller"),
      param("itemName", "CName", "Fixture Pebble"),
    ]),
  ],
});

/** A graph that refers to no quest and that quest 1's graph plays, with one marker. */
const playedGraph = writeResource({
  chunks: [
    { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
    { className: "CQuestGraph", parent: 0, properties: [] },
    dynamicMappin(1, "fq_ferry", true, "EDM_QuestAvailable"),
    // Quest 1 plays the graph, so the cup it hands over is quest 1's.
    scriptBlock(1, "AddItemQuest", [
      param("targetTag", "CName", "PLAYER"),
      param("itemName", "CName", "Fixture Cup"),
    ]),
  ],
});

/** Quest 2's graph that plays the scene quest 1 also plays (tools/fixtures/quest-givers.ts). */
const contractThanksGraph = writeResource({
  imports: [{ path: SHARED_SCENE, className: "CStoryScene", flags: 0 }],
  chunks: [
    { className: "CQuestPhase", properties: [] },
    { className: "CQuestGraph", parent: 0, properties: [] },
    journalBlock(1, 3),
    journalPath(2, Q2),
    {
      className: "CQuestSceneBlock",
      parent: 1,
      properties: [prop("scene", "soft:CStoryScene", { import: 0 })],
    },
  ],
});

/** A debug graph's give, and a living-world event's: neither is a quest's. */
const giveGraph = (item: string) =>
  writeResource({
    chunks: [
      { className: "CQuestPhase", properties: [] },
      { className: "CQuestGraph", parent: 0, properties: [] },
      scriptBlock(1, "AddItemQuest", [
        param("targetTag", "CName", "PLAYER"),
        param("itemName", "CName", item),
      ]),
    ],
  });

/**
 * Quest 2's start: reading the map, entering the gate's trigger, talking to
 * the miller and quest 1's success each lead to the block that activates it.
 */
const contractGraph = writeResource({
  chunks: [
    { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
    { className: "CQuestGraph", parent: 0, properties: [] },
    {
      ...journalBlock(1, 3),
      properties: [
        ...journalBlock(1, 3).properties,
        connections([
          [5, "In"],
          [9, "Activate"],
        ]),
      ],
    },
    journalPath(2, Q1),
    {
      className: "CQuestFactsDBChangingBlock",
      parent: 1,
      properties: [connections([[2, "Success"]])],
    },
    {
      className: "CQuestPauseConditionBlock",
      parent: 1,
      properties: [
        connections([[9, "Activate"]]),
        prop(
          "conditions",
          "array:2,0,ptr:IQuestCondition",
          [6, 7, 11, 12, 13, 14].map((chunk) => ({ chunk })),
        ),
      ],
    },
    {
      className: "W3QuestCond_BookHasBeenRead",
      parent: 5,
      properties: [prop("bookName", "CName", "Fixture Map")],
    },
    {
      className: "CQuestEnterTriggerCondition",
      parent: 5,
      properties: [prop("triggerTag", "CName", "fq_gate")],
    },
    {
      className: "CQuestInteractionDialogBlock",
      parent: 1,
      properties: [connections([[9, "Activate"]]), prop("actorTags", "TagList", ["fq_miller"])],
    },
    journalBlock(1, 10),
    journalPath(9, Q2),
    // No start: the player outside an area, leaving one, another character inside one, and
    // the player holding fewer than one letter.
    {
      className: "CQuestInsideTriggerCondition",
      parent: 5,
      properties: [prop("triggerTag", "CName", "fq_outside"), prop("isInside", "Bool", false)],
    },
    {
      className: "CQuestEnterTriggerCondition",
      parent: 5,
      properties: [prop("triggerTag", "CName", "fq_leave"), prop("onAreaEntry", "Bool", false)],
    },
    {
      className: "CQuestInsideTriggerCondition",
      parent: 5,
      properties: [prop("triggerTag", "CName", "fq_paddock"), prop("tag", "CName", "fq_horse")],
    },
    {
      className: "CQuestActorCondition",
      parent: 5,
      properties: [
        prop("actorTag", "CName", "PLAYER"),
        prop("checkType", "ptr:IActorConditionType", { chunk: 15 }),
      ],
    },
    {
      className: "CQCHasItem",
      parent: 14,
      properties: [
        prop("item", "CName", "Fixture Letter"),
        prop("compareFunc", "ECompareFunc", "CF_Less"),
      ],
    },
  ],
});

const objectiveGuid = (n: string): string => `B0000000-00000000-00000000-0000000${n}`;

/**
 * Quest 1's play: from the graph's input the orchard comes before the notice, then the strongbox,
 * against the journal's order. The input also leads straight to the notice, and the strongbox back
 * to the orchard, so only the longest path puts the orchard first; the graph activates no other
 * objective of quest 1.
 */
const errandPlayGraph = writeResource({
  chunks: [
    { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
    { className: "CQuestGraph", parent: 0, properties: [] },
    {
      className: "CQuestPhaseInputBlock",
      parent: 1,
      properties: [
        connections([
          [3, "Activate"],
          [6, "Activate"],
        ]),
      ],
    },
    {
      ...journalBlock(1, 4),
      properties: [...journalBlock(1, 4).properties, connections([[6, "Activate"]])],
    },
    journalPath(3, Q1, 5),
    journalPath(4, objectiveGuid("2")),
    {
      ...journalBlock(1, 7),
      properties: [...journalBlock(1, 7).properties, connections([[9, "Activate"]])],
    },
    journalPath(6, Q1, 8),
    journalPath(7, objectiveGuid("1")),
    {
      ...journalBlock(1, 10),
      properties: [...journalBlock(1, 10).properties, connections([[3, "Activate"]])],
    },
    journalPath(9, Q1, 11),
    journalPath(10, objectiveGuid("5")),
  ],
});

/** A graph that refers to quests 1 and 2, with one marker. */
const sharedGraph = writeResource({
  chunks: [
    { className: "CQuestPhase", properties: [] },
    { className: "CQuestGraph", parent: 0, properties: [] },
    journalBlock(1, 3),
    journalPath(2, Q1),
    journalBlock(1, 5),
    journalPath(4, Q2),
    dynamicMappin(1, "fq_orchard", true, "EDM_EP1QuestAvailable"),
  ],
});

/** A graph that refers to no quest, with one marker. */
const looseGraph = writeResource({
  chunks: [
    { className: "CQuest", properties: [] },
    { className: "CQuestGraph", parent: 0, properties: [] },
    dynamicMappin(1, "fq_miller", true, "EDM_QuestAvailable"),
    // A graph no quest plays hands Geralt a towel and a spear: an unnamed quest's.
    scriptBlock(1, "AddItemQuestExt", [
      param("targetTag", "CName", "PLAYER"),
      param("items", "array:2,0,SItemExt", [
        {
          struct: [
            prop("itemName", "SItemNameProperty", {
              struct: [prop("itemName", "CName", "Fixture Towel")],
            }),
          ],
        },
        {
          struct: [
            prop("itemName", "SItemNameProperty", {
              struct: [prop("itemName", "CName", "Fixture Spear")],
            }),
          ],
        },
      ]),
    ]),
  ],
});

const QUEST_LEVELS_DLC = "dlc/fixturequests/data/gameplay/globals/quest_levels.csv";

/** A quest level table: the header, then each `baseName;level` row. */
const levelTable = (rows: ReadonlyArray<string>): Uint8Array =>
  new TextEncoder().encode(["Quest Name;Level", ...rows, ""].join("\r\n"));

/** An add-on whose one mounter names its quest level table, in the game's backslashes. */
const levelsMounter = writeResource({
  chunks: [
    {
      className: DLC_DEFINITION_CLASS,
      properties: [prop("mounters", "array:2,0,ptr:IGameplayDLCMounter", [{ chunk: 1 }])],
    },
    {
      className: QUEST_MOUNTER_CLASS,
      parent: 0,
      properties: [prop("questLevelsFilePath", "String", QUEST_LEVELS_DLC.replaceAll("/", "\\"))],
    },
  ],
});

const resource = (path: string, bytes: Uint8Array, bundle = STARTUP, compression: 0 | 1 = 1) => ({
  bundle,
  path,
  bytes,
  compression,
});

/**
 * The quests of Fixture Land: four quest journals and a group journal; the
 * layers, cooked quest pins and communities their map pins join to; a notice
 * board pin and a vault interior with its entrance pin; three quest graphs
 * with start markers, one given to quest 1, one shared by quests 1 and 2 and
 * one that refers to no quest. Quest 3 names no
 * world, quest 4 and objectives C and D have titles the tables lack, and
 * `fq_nowhere` has no stored position in Fixture Land. Its placed entity is in another world.
 */
export const questsPart: FixturePart = {
  resources: [
    resource("gameplay/journal/quests/fixture_errand.journal", errand),
    resource("dlc/ep1/journal/quests/fixture_contract.journal", contract, "ep1.bundle"),
    resource("gameplay/journal/quests/fixture_wide_world.journal", wideWorld),
    resource("gameplay/journal/quests/fixture_debug.journal", debug),
    resource("gameplay/journal/quests/fixture_group.journal", group),
    resource(
      "levels/fixture_land/quests/fixture_errand.w2l",
      taggedLayer([
        ["fq_board", [60, -60, 5]],
        ["fq_orchard", [120, -80, 6]],
        ["fq_miller", [90, -120, 4]],
        ["fq_baker", [160, -180, 20]],
        ["fq_strongbox", [170, -170, 5]],
        ["fq_door", [180, -160, 5]],
        ["fq_ferry", [75, -185, 2]],
        ["fq_ferry", [70, -180, 2]],
        ["fq_nowhere"],
        ["fq_roaster_home_ap", [100, -90, 3]],
        ["fq_roaster_mill_ap", [95, -125, 4]],
        // The gate's trigger area: 6 m by 8 m round (141, -120), so a 5 m circle.
        [
          "fq_gate",
          [140, -120, 4],
          [
            [138, -124, 4],
            [144, -124, 4],
            [144, -116, 4],
            [138, -116, 4],
          ],
        ],
        ["fq_outside", [150, -130, 4]],
        ["fq_leave", [155, -135, 4]],
        ["fq_paddock", [160, -140, 4]],
      ]),
    ),
    resource("levels/other_land/quests/far.w2l", taggedLayer([["fq_nowhere", [1, 1, 1]]])),
    resource("dlc/fixturequests/fixturequests.reddlc", pinsMounter(WORLD, QUEST_PINS), STARTUP, 0),
    resource(
      QUEST_PINS,
      pinFile([
        pinRecord("fixture_quest_board", "NoticeBoard", ["fixture_quest_board"], [60, -60, 5]),
        pinRecord(
          "fixture_quest_vault_entrance",
          "Entrance",
          ["fixture_quest_vault_entrance"],
          [145, -170, 5],
        ),
      ]),
    ),
    resource(
      "levels/fixture_land/quests/fixture_vault.w2l",
      writeLayer([
        roomEntity({
          guid: "90000000-00000000-00000000-00000001",
          texture: VAULT,
          box: { minX: 150, minY: -190, minZ: 0, maxX: 190, maxY: -150, maxZ: 10 },
        }),
      ]),
    ),
    resource(
      "gameplay/community/fixture_courier.w2comm",
      community(
        [
          {
            tags: ["fq_courier"],
            phases: [[110, -100, 5], [112, -102, 5], [110, -100, 5], undefined],
          },
          { tags: ["fq_bystander"], phases: [[1, 1, 1]] },
        ],
        ["quests\\courier;levels\\fixture_land\\fixture_land"],
      ),
    ),
    resource(
      "gameplay/community/fixture_courier_road.w2comm",
      community([{ tags: ["fq_courier"], phases: [[114, -104, 5]] }], []),
    ),
    resource(
      "gameplay/community/fixture_trader.w2comm",
      community(
        [{ tags: ["fq_trader"], phases: [[150, -60, 5]] }],
        [
          "quests\\trader;levels\\fixture_land\\fixture_land",
          "quests\\trader;levels\\other_land\\other_land",
        ],
      ),
    ),
    resource(ROASTER_COMMUNITY, roasterCommunity),
    resource("game/hub_pins/fixture_land.w2qm", cookedQuestPins),
    resource("gameplay/quests/fixture_errand.w2phase", errandGraph),
    resource("gameplay/quests/fixture_shared.w2phase", sharedGraph),
    resource("gameplay/quests/fixture_loose.w2quest", looseGraph),
    resource(PLAYED_GRAPH, playedGraph),
    resource("gameplay/quests/fixture_contract_thanks.w2phase", contractThanksGraph),
    resource("gameplay/quests/debug/fixture_debug_gifts.w2phase", giveGraph("Fixture Trinket")),
    resource("living_world/fixture_fair.w2phase", giveGraph("Fixture Club")),
    resource("gameplay/quests/fixture_contract.w2phase", contractGraph),
    resource("gameplay/quests/fixture_errand_play.w2phase", errandPlayGraph),
    // The add-on raises the contract from level 1; the wide world's level 1 is shown as none.
    resource(
      QUEST_LEVELS_FILE,
      levelTable(["fixture_errand;7", "fixture_contract;1", "fixture_wide_world;1"]),
      STARTUP,
      0,
    ),
    resource("dlc/fixturelevels/fixturelevels.reddlc", levelsMounter, STARTUP, 0),
    resource(QUEST_LEVELS_DLC, levelTable(["fixture_contract;12"]), STARTUP, 0),
  ],
  textures: [flatPicture(VAULT, 320, 320, [255, 255, 0])],
  strings: [
    { id: 9000400, text: "The Fixture Errand" },
    { id: 9000401, text: "Read the notice at the crossing." },
    { id: 9000402, text: "Search the old orchard." },
    { id: 9000403, text: "Side with the miller." },
    { id: 9000404, text: "Side with the baker." },
    { id: 9000405, text: "Find the strongbox in the vault." },
    { id: 9000406, text: "Wait until dusk." },
    { id: 9000407, text: "Talk to the courier." },
    { id: 9000408, text: "Follow the wandering trader." },
    { id: 9000409, text: "Open the sealed door." },
    { id: 9000410, text: "Report to the outpost." },
    { id: 9000411, text: "Check the ferry landing." },
    { id: 9000413, text: "The Fixture Contract" },
    { id: 9000414, text: "Track the beast." },
    { id: 9000415, text: "The Wide World" },
    { id: 9000416, text: "Travel on." },
    { id: 9000417, text: "A notice at the crossing<br>asks for a helping hand." },
    { id: 9000418, text: "The miller and the baker each want the orchard." },
    { id: 9000419, text: "Something has been taking sheep." },
    { id: 9000420, text: "Suggested level", key: "panel_item_required_level" },
  ],
};
