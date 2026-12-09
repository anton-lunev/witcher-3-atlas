import { QUEST_PINS_CLASS } from "../extract/quests.ts";
import type { FixturePart } from "./build.ts";
import { flatPicture, roomEntity } from "./interiors.ts";
import { pinRecord } from "./pins.ts";
import { pinFile, pinsMounter } from "./regions.ts";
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
  readonly phases: ReadonlyArray<ReadonlyArray<FixtureObjective>>;
}

/** A journal entry: a chunk of `className` with `properties`, whose `children` are its child entries. */
interface JournalEntry {
  readonly className: string;
  readonly properties: ReadonlyArray<FixtureProperty>;
  readonly children?: ReadonlyArray<JournalEntry>;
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
  const add = ({ className, properties, children = [] }: JournalEntry, parent: number): number => {
    const index = chunks.length;
    // Held until the children have their chunk indexes.
    chunks.push({ className, parent, properties: [] });
    const pointers: ReadonlyArray<FixtureValue> = children.map((child) => ({
      chunk: add(child, index),
    }));
    chunks[index] = {
      className,
      parent,
      properties: [
        ...properties,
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
    ],
    children: [
      { className: "CJournalQuestDescriptionGroup", properties: [] },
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
  phases: [[{ n: "1", title: 9000414, pins: [{ tag: "fq_tracks", radius: 12 }] }]],
});

const wideWorld = questJournal({ n: 3, title: 9000415, phases: [[{ n: "E", title: 9000416 }]] });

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

/** A layer of `CGameplayEntity` entities, each with one tag and a position. */
const taggedLayer = (entities: ReadonlyArray<readonly [string, Triple]>): Uint8Array =>
  writeLayer(
    entities.map(([tag, [x, y, z]]) => ({
      className: "CGameplayEntity",
      tags: [tag],
      transform: { position: { x, y, z } },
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

const resource = (path: string, bytes: Uint8Array, bundle = STARTUP, compression: 0 | 1 = 1) => ({
  bundle,
  path,
  bytes,
  compression,
});

/**
 * The quests of Fixture Land: four quest journals and a group journal; the
 * layers, cooked quest pins and communities their map pins join to; a notice
 * board pin and a vault interior with its entrance pin. Quest 3 names no
 * world, quest 4 and objectives C and D have titles the tables lack, and
 * `fq_nowhere` is placed only in a world that is no region.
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
    resource(
      "gameplay/community/fixture_roaster.w2comm",
      community(
        [{ tags: ["fq_roaster"], phases: [undefined] }],
        ["quests\\roaster;levels\\fixture_land\\fixture_land"],
      ),
    ),
    resource("game/hub_pins/fixture_land.w2qm", cookedQuestPins),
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
  ],
};
