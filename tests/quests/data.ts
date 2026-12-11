import { Schema } from "effect";
import {
  FeatureId,
  FloorId,
  QuestEvidence,
  QuestId,
  QuestIndex,
  QuestLocation,
  QuestObjective,
  QuestPoint,
  StringsFile,
  WorldPosition,
} from "../../src/data/schema.ts";
import type { FloorOwner } from "../../src/quests/model.ts";

export const Q1 = "A0000000-00000000-00000000-00000001";
export const Q2 = "A0000000-00000000-00000000-00000002";
const evidence: typeof QuestEvidence.Encoded = {
  join: "layer-entity",
  bundle: "startup.bundle",
  depotPath: "levels/fixture_land/quests/fixture_errand.w2l",
  index: 1,
};
const point = (
  tag: string,
  x: number,
  y: number,
  extra: Pick<typeof QuestPoint.Encoded, "featureId" | "floorId"> = {},
): typeof QuestPoint.Encoded => ({
  _tag: "Point",
  tag,
  position: { x, y, z: 5 },
  evidence,
  ...extra,
});
const objectiveOf = (
  quest: string,
  n: number,
  stage: number,
  text: string,
  locations: ReadonlyArray<typeof QuestLocation.Encoded>,
): typeof QuestObjective.Encoded => ({
  id: `${quest}/B0000000-00000000-00000000-0000000${n}`,
  order: n - 1,
  stage,
  textStringId: text,
  locations,
});
export const index = Schema.decodeSync(QuestIndex)({
  region: "fixture-land",
  quests: [
    {
      id: Q1,
      type: "secondary",
      titleStringId: "9000400",
      expansion: "base",
      journal: {
        bundle: "startup.bundle",
        depotPath: "gameplay/journal/quests/fixture_errand.journal",
      },
      starts: [
        {
          marker: "notice-board",
          graph: {
            bundle: "startup.bundle",
            depotPath: "gameplay/quests/fixture_errand.w2phase",
            index: 5,
          },
          location: point("fq_board", 60, -60, {
            featureId: "fixture-land/NoticeBoard/fixture_quest_board",
          }),
        },
      ],
      objectives: [
        objectiveOf(Q1, 1, 0, "9000401", [
          point("fq_board", 60, -60, { featureId: "fixture-land/NoticeBoard/fixture_quest_board" }),
        ]),
        objectiveOf(Q1, 2, 0, "9000402", [
          {
            _tag: "SearchArea",
            tag: "fq_orchard",
            centre: { x: 120, y: -80, z: 6 },
            radius: 25,
            evidence,
          },
        ]),
        objectiveOf(Q1, 3, 1, "9000405", [
          point("fq_strongbox", 170, -170, { floorId: "vault-floor" }),
        ]),
        objectiveOf(Q1, 4, 1, "9000406", [{ _tag: "Unresolved", reason: "no-map-pin" }]),
        objectiveOf(Q1, 5, 1, "9000407", [
          {
            _tag: "MobileTarget",
            entityTag: "fq_courier",
            knownPositions: [
              { x: 110, y: -100, z: 5 },
              { x: 112, y: -102, z: 5 },
            ],
            evidence: [],
          },
        ]),
        objectiveOf(Q1, 6, 1, "9000409", [
          {
            _tag: "ConditionalTarget",
            condition: "disabled-at-start",
            target: point("fq_door", 180, -160, { floorId: "vault-floor" }),
          },
        ]),
      ],
    },
    {
      id: Q2,
      type: "contract",
      titleStringId: "9000413",
      expansion: "hearts-of-stone",
      journal: {
        bundle: "ep1.bundle",
        depotPath: "dlc/ep1/journal/quests/fixture_contract.journal",
      },
      starts: [
        {
          marker: "quest-available",
          graph: {
            bundle: "ep1.bundle",
            depotPath: "dlc/ep1/quests/fixture_contract.w2phase",
            index: 3,
          },
          location: point("fq_hunter", 80, -90),
        },
        {
          marker: "quest-available",
          graph: {
            bundle: "ep1.bundle",
            depotPath: "dlc/ep1/quests/fixture_contract.w2phase",
            index: 4,
          },
          location: {
            _tag: "MobileTarget",
            entityTag: "fq_roaster",
            knownPositions: [],
            evidence: [],
          },
        },
      ],
      objectives: [
        objectiveOf(Q2, 1, 0, "9000414", [
          {
            _tag: "SearchArea",
            tag: "fq_tracks",
            centre: { x: 130, y: -140, z: 3 },
            radius: 12,
            evidence,
          },
        ]),
      ],
    },
    {
      id: "A0000000-00000000-00000000-00000009",
      type: "main",
      titleStringId: "9000599",
      expansion: "base",
      journal: { bundle: "startup.bundle", depotPath: "gameplay/journal/quests/untitled.journal" },
      starts: [],
      objectives: [],
    },
    {
      id: "A0000000-00000000-00000000-0000000A",
      type: "treasure-hunt",
      titleStringId: "9000600",
      expansion: "base",
      journal: {
        bundle: "startup.bundle",
        depotPath: "gameplay/journal/quests/untitled-hunt.journal",
      },
      starts: [],
      objectives: [],
    },
  ],
});
export const strings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    "9000400": "The Fixture Errand",
    "9000401": "Read the notice at the crossing.",
    "9000402": "Search the old orchard.",
    "9000405": "Find the strongbox in the vault.",
    "9000406": "Wait until dusk.",
    "9000407": "Talk to the courier.",
    "9000409": "Open the sealed door.",
    "9000413": "The Fixture Contract",
    "9000414": "Track the beast.",
  },
});
export const [errand, contract] = index.quests;
// The index with the errand's objectives at `unknown` (their `order`s) flagged as the graph never
// reaching them: the others rank first by play, the flagged ones after, as the extractor writes.
export const withUnorderedErrand = (unknown: ReadonlyArray<number>): typeof index => ({
  ...index,
  quests: index.quests.map((quest) => {
    if (quest.id !== Q1) return quest;
    const known = quest.objectives.filter(({ order }) => !unknown.includes(order));
    return {
      ...quest,
      objectives: quest.objectives.map((objective) =>
        unknown.includes(objective.order)
          ? {
              ...objective,
              playOrder: known.length + unknown.indexOf(objective.order),
              orderUnknown: true as const,
            }
          : { ...objective, playOrder: known.indexOf(objective) },
      ),
    };
  }),
});
export const q1 = Schema.decodeSync(QuestId)(Q1);
export const q2 = Schema.decodeSync(QuestId)(Q2);
export const entrance = Schema.decodeSync(FeatureId)(
  "fixture-land/Entrance/fixture_quest_vault_entrance",
);
export const vaultFloor = Schema.decodeSync(FloorId)("vault-floor");
export const interiors: ReadonlyArray<FloorOwner> = [
  { entrances: [], floors: [{ id: Schema.decodeSync(FloorId)("other-floor") }] },
  {
    entrances: [
      {
        featureId: entrance,
        floorId: vaultFloor,
        position: Schema.decodeSync(WorldPosition)({ x: 145, y: -170, z: 5 }),
      },
    ],
    floors: [{ id: vaultFloor }],
  },
];
