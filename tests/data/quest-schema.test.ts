import { Schema } from "effect";
import { expect, test } from "vitest";
import { Quest, QuestIndex, QuestLocation, QuestStart } from "../../src/data/schema.ts";

const layer = {
  join: "layer-entity",
  bundle: "startup.bundle",
  depotPath: "levels/fixture_land/quests/fixture_errand.w2l",
  index: 2,
};
const community = {
  join: "community",
  bundle: "startup.bundle",
  depotPath: "gameplay/community/fixture_courier.w2comm",
  index: 0,
};
const QUEST = "A0000000-00000000-00000000-00000001";

const quest = {
  id: QUEST,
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
      location: {
        _tag: "Point",
        tag: "fq_board",
        position: { x: 60, y: -60, z: 5 },
        featureId: "fixture-land/NoticeBoard/fixture_quest_board",
        evidence: { ...layer, index: 1 },
      },
    },
  ],
  objectives: [
    {
      id: `${QUEST}/B0000000-00000000-00000000-00000002`,
      order: 0,
      stage: 0,
      textStringId: "9000402",
      count: 3,
      locations: [
        {
          _tag: "SearchArea",
          tag: "fq_orchard",
          centre: { x: 120, y: -80, z: 6 },
          radius: 25,
          evidence: layer,
        },
      ],
    },
    {
      id: `${QUEST}/B0000000-00000000-00000000-00000003`,
      order: 1,
      stage: 1,
      branch: 1,
      textStringId: "9000403",
      locations: [
        {
          _tag: "ConditionalTarget",
          condition: "disabled-at-start",
          target: {
            _tag: "Point",
            tag: "fq_door",
            position: { x: 180, y: -160, z: 5 },
            floorId: "vault-floor",
            evidence: { ...layer, index: 6 },
          },
        },
        {
          _tag: "MobileTarget",
          entityTag: "fq_courier",
          knownPositions: [{ x: 110, y: -100, z: 5 }],
          evidence: [community],
        },
        { _tag: "Unresolved", tag: "fq_nowhere", reason: "not-found" },
        { _tag: "Unresolved", reason: "no-map-pin" },
      ],
    },
  ],
};
const index = { region: "fixture-land", quests: [quest] };

test("a quest index round-trips with all five location variants", () => {
  const decoded = Schema.decodeUnknownSync(QuestIndex)(index);
  expect(Schema.encodeSync(QuestIndex)(decoded)).toEqual(index);
  const tags = decoded.quests[0]!.objectives.flatMap((objective) =>
    objective.locations.map((location) => location._tag),
  );
  expect(tags).toEqual([
    "SearchArea",
    "ConditionalTarget",
    "MobileTarget",
    "Unresolved",
    "Unresolved",
  ]);
  expect(decoded.quests[0]!.starts[0]!.location._tag).toBe("Point");
});

test("optional keys stay absent", () => {
  const decoded = Schema.decodeUnknownSync(Quest)(quest);
  const first = decoded.objectives[0]!;
  const second = decoded.objectives[1]!;
  const area = first.locations[0]!;
  const conditional = second.locations[0]!;
  const unresolved = second.locations[3]!;
  expect(first).not.toHaveProperty("branch");
  expect(second).not.toHaveProperty("count");
  expect(decoded.starts[0]!.location).not.toHaveProperty("floorId");
  expect(area).not.toHaveProperty("floorId");
  expect(conditional).not.toHaveProperty("target.featureId");
  expect(unresolved).not.toHaveProperty("tag");
});

test.each([1.5, -1])("a quest start rejects graph index %s", (graphIndex) => {
  const start = quest.starts[0]!;
  expect(() =>
    Schema.decodeUnknownSync(QuestStart)({
      ...start,
      graph: { ...start.graph, index: graphIndex },
    }),
  ).toThrow(/index/);
});

test("a conditional target cannot wrap another conditional target", () => {
  const inner = {
    _tag: "ConditionalTarget",
    condition: "disabled-at-start",
    target: { _tag: "Unresolved", reason: "no-tag" },
  };
  expect(() => Schema.decodeUnknownSync(QuestLocation)(inner)).not.toThrow();
  expect(() =>
    Schema.decodeUnknownSync(QuestLocation)({
      _tag: "ConditionalTarget",
      condition: "disabled-at-start",
      target: inner,
    }),
  ).toThrow();
});

test("an unknown reason, quest type, join or a missing coordinate fails", () => {
  expect(() =>
    Schema.decodeUnknownSync(QuestLocation)({ _tag: "Unresolved", reason: "origin" }),
  ).toThrow();
  expect(() => Schema.decodeUnknownSync(Quest)({ ...quest, type: "errand" })).toThrow(/type/);
  expect(() =>
    Schema.decodeUnknownSync(QuestLocation)({
      _tag: "Point",
      tag: "t",
      position: { x: 1, y: 2, z: 3 },
      evidence: { ...layer, join: "guess" },
    }),
  ).toThrow();
  expect(() =>
    Schema.decodeUnknownSync(QuestLocation)({
      _tag: "Point",
      tag: "t",
      position: { x: 1, y: 2 },
      evidence: layer,
    }),
  ).toThrow(/position/);
  expect(() =>
    Schema.decodeUnknownSync(QuestLocation)({
      _tag: "SearchArea",
      tag: "t",
      centre: { x: 1, y: 2, z: 3 },
      evidence: layer,
    }),
  ).toThrow(/radius/);
});

test("locations are matched exhaustively", () => {
  const describe = (location: QuestLocation): string => {
    switch (location._tag) {
      case "Point":
        return `point ${location.position.x}`;
      case "SearchArea":
        return `area ${location.radius}`;
      case "MobileTarget":
        return `mobile ${location.knownPositions.length}`;
      case "Unresolved":
        return `unresolved ${location.reason}`;
      case "ConditionalTarget":
        return `conditional ${describe(location.target)}`;
    }
  };
  const locations = Schema.decodeUnknownSync(QuestIndex)(index).quests[0]!.objectives.flatMap(
    (objective) => objective.locations,
  );
  expect(locations.map(describe)).toEqual([
    "area 25",
    "conditional point 180",
    "mobile 1",
    "unresolved not-found",
    "unresolved no-map-pin",
  ]);
});

test.each([
  ["order", -1],
  ["stage", 0.5],
  ["count", -2],
])("an objective %s of %d fails: it is a whole number", (field, value) => {
  const [objective] = quest.objectives;
  const bad = { ...quest, objectives: [{ ...objective, [field]: value }] };
  expect(() => Schema.decodeUnknownSync(Quest)(bad)).toThrow(new RegExp(field));
});

test("an evidence chunk index is a whole number, as a graph's is", () => {
  const point = { ...quest.starts[0]!.location, evidence: { ...layer, index: -1 } };
  expect(() => Schema.decodeUnknownSync(QuestLocation)(point)).toThrow(/index/);
});
