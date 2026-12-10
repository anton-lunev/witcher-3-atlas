import { Schema } from "effect";
import { expect, test } from "vitest";
import { FloorId, QuestId, QuestLocation, WorldPosition } from "../../src/data/schema.ts";
import {
  entranceFor,
  floorMarkers,
  focusOf,
  hiddenCount,
  mapMarkers,
  markersOf,
  questEntries,
  visibleObjectives,
} from "../../src/quests/model.ts";
import {
  Q1,
  Q2,
  contract,
  entrance,
  errand,
  index,
  interiors,
  q1,
  q2,
  strings,
  vaultFloor,
} from "./data.ts";

const summary = (markers: ReturnType<typeof markersOf>) =>
  markers.map(
    (marker) =>
      `${marker.source === "start" ? "start" : marker.source.slice(-1)}:${marker.kind}:${marker.position.x},${marker.position.y}`,
  );

test("only the first stage is visible until the quest is revealed", () => {
  expect(visibleObjectives(errand!, false).map((objective) => objective.order)).toEqual([0, 1]);
  expect(hiddenCount(errand!, false)).toBe(4);
  expect(visibleObjectives(errand!, true).map((objective) => objective.order)).toEqual([
    0, 1, 2, 3, 4, 5,
  ]);
  expect(hiddenCount(errand!, true)).toBe(0);
});

test("each location variant gives the markers its stored positions allow", () => {
  const all = errand!.objectives.flatMap((objective) =>
    markersOf(q1, objective.id, objective.locations),
  );
  expect(
    all.map(({ kind, radius, conditional, floorId }) => ({ kind, radius, conditional, floorId })),
  ).toEqual([
    { kind: "point", radius: 0, conditional: false, floorId: undefined },
    { kind: "area", radius: 25, conditional: false, floorId: undefined },
    { kind: "point", radius: 0, conditional: false, floorId: "vault-floor" },
    { kind: "mobile", radius: 0, conditional: false, floorId: undefined },
    { kind: "mobile", radius: 0, conditional: false, floorId: undefined },
    { kind: "point", radius: 0, conditional: true, floorId: "vault-floor" },
  ]);
  expect(markersOf(q1, errand!.objectives[3]!.id, errand!.objectives[3]!.locations)).toEqual([]);
});

test("with no quest chosen the map holds only starts, of the types that are not hidden", () => {
  expect(summary(mapMarkers(index.quests, undefined, [], []))).toEqual([
    "start:point:60,-60",
    "start:point:80,-90",
  ]);
  expect(summary(mapMarkers(index.quests, undefined, [q1], []))).toEqual([
    "start:point:60,-60",
    "start:point:80,-90",
  ]);
  expect(summary(mapMarkers(index.quests, undefined, [], ["contract"]))).toEqual([
    "start:point:60,-60",
  ]);
});

test("a start is drawn with the pin its marker names, else its quest's expansion's", () => {
  const [start] = contract!.starts;
  const pins = (quests: typeof index.quests) =>
    mapMarkers(quests, undefined, [], []).map((marker) => [marker.quest, marker.pin]);
  expect(pins(index.quests)).toEqual([
    [Q1, "QuestAvailable"],
    [Q2, "QuestAvailableHoS"],
  ]);
  expect(pins([{ ...contract!, starts: [{ ...start!, pin: "QuestAvailableBaW" }] }])).toEqual([
    [Q2, "QuestAvailableBaW"],
  ]);
});

test("an area start carries its pin and follows the quest-type filter as a point start does", () => {
  const [start] = contract!.starts;
  if (start?.location._tag !== "Point") throw new Error("Expected a point start");
  const centre = Schema.decodeSync(WorldPosition)({ x: 141, y: -120, z: 4 });
  const { tag, evidence } = start.location;
  const location = Schema.decodeSync(QuestLocation)({
    _tag: "SearchArea",
    tag,
    centre,
    radius: 5,
    evidence,
  });
  const area = { ...contract!, starts: [{ ...start, location }] };
  expect(
    mapMarkers([area], undefined, [], []).map(({ kind, position, radius, pin }) => [
      kind,
      position,
      radius,
      pin,
    ]),
  ).toEqual([["area", centre, 5, "QuestAvailableHoS"]]);
  expect(mapMarkers([area], undefined, [], ["contract"])).toEqual([]);
});

test("a quest collapses identical starts and keeps distinct positions", () => {
  const start = errand!.starts[0]!;
  const { location } = start;
  if (location._tag !== "Point") throw new Error("Expected a point start");
  const otherPosition = Schema.decodeSync(WorldPosition)({ x: 60, y: -60, z: 6 });
  const starts = [
    start,
    { ...start, location: { ...location, position: { ...location.position } } },
    { ...start, location: { ...location, position: otherPosition } },
  ];
  const expected = [location.position, otherPosition];
  const locations = starts.map((start) => start.location);
  expect(markersOf(q1, "start", locations).map((marker) => marker.position)).toEqual(expected);
  expect(
    mapMarkers([{ ...errand!, starts }], undefined, [], []).map((marker) => marker.position),
  ).toEqual(expected);
});

test("a point and a search area at the same position both remain on the map", () => {
  const objective = errand!.objectives[0]!;
  const point = objective.locations[0]!;
  const area = errand!.objectives[1]!.locations[0]!;
  if (point._tag !== "Point" || area._tag !== "SearchArea") {
    throw new Error("Expected a point and a search area");
  }
  const markers = markersOf(q1, objective.id, [point, { ...area, centre: point.position }]);
  expect(markers.map(({ kind, radius, position }) => ({ kind, radius, position }))).toEqual([
    { kind: "point", radius: 0, position: point.position },
    { kind: "area", radius: area.radius, position: point.position },
  ]);
});

test("identical markers collapse and retain the full original marker", () => {
  const point = errand!.starts[0]!.location;
  if (point._tag !== "Point") throw new Error("Expected a point start");
  const original = { ...point, floorId: vaultFloor };
  const duplicate = { ...original, position: { ...original.position } };
  expect(markersOf(q1, "start", [original, duplicate])).toEqual([
    {
      quest: q1,
      source: "start",
      kind: "point",
      position: original.position,
      radius: 0,
      conditional: false,
      floorId: vaultFloor,
      featureId: original.featureId,
    },
  ]);
});

test("a chosen quest shows its start and its visible objectives, and later stages only once revealed", () => {
  expect(summary(mapMarkers(index.quests, q1, [], []))).toEqual([
    "start:point:60,-60",
    "1:point:60,-60",
    "2:area:120,-80",
  ]);
  expect(summary(mapMarkers(index.quests, q1, [q2], []))).toEqual([
    "start:point:60,-60",
    "1:point:60,-60",
    "2:area:120,-80",
  ]);
  expect(summary(mapMarkers(index.quests, q1, [q1], []))).toEqual([
    "start:point:60,-60",
    "1:point:60,-60",
    "2:area:120,-80",
    "3:point:170,-170",
    "5:mobile:110,-100",
    "5:mobile:112,-102",
    "6:point:180,-160",
  ]);
  expect(summary(mapMarkers(index.quests, q2, [], ["contract"]))).toEqual([
    "start:point:80,-90",
    "1:area:130,-140",
  ]);
  expect(
    mapMarkers(
      index.quests,
      Schema.decodeSync(QuestId)("A0000000-00000000-00000000-000000FF"),
      [],
      [],
    ),
  ).toEqual([]);
});

test("an indoor objective leads to its entrance, an outdoor one to itself, and an unresolved one nowhere", () => {
  expect(entranceFor(interiors, vaultFloor)?.featureId).toBe(entrance);
  expect(entranceFor(interiors, Schema.decodeSync(FloorId)("other-floor"))).toBeUndefined();
  expect(focusOf(errand!.objectives[2]!, q1, interiors)).toEqual({
    x: 145,
    y: -170,
    sel: entrance,
  });
  expect(focusOf(errand!.objectives[2]!, q1, [])).toEqual({ x: 170, y: -170, sel: undefined });
  expect(focusOf(errand!.objectives[0]!, q1, interiors)).toEqual({
    x: 60,
    y: -60,
    sel: "fixture-land/NoticeBoard/fixture_quest_board",
  });
  expect(focusOf(errand!.objectives[1]!, q1, interiors)).toEqual({
    x: 120,
    y: -80,
    sel: undefined,
  });
  expect(focusOf(errand!.objectives[4]!, q1, interiors)).toEqual({
    x: 110,
    y: -100,
    sel: undefined,
  });
  expect(focusOf(errand!.objectives[3]!, q1, interiors)).toBeUndefined();
});

test("floor markers exist only for visible indoor objectives and carry the objective's text", () => {
  expect(floorMarkers(errand!, false, strings)).toEqual([]);
  expect(floorMarkers(errand!, true, strings)).toEqual([
    {
      floorId: "vault-floor",
      position: { x: 170, y: -170, z: 5 },
      label: "Find the strongbox in the vault.",
    },
    { floorId: "vault-floor", position: { x: 180, y: -160, z: 5 }, label: "Open the sealed door." },
  ]);
  expect(floorMarkers(contract!, true, strings)).toEqual([]);
});

test("floor markers merge by floor, text and all three coordinates across objectives", () => {
  const [strongbox, door] = [errand!.objectives[2]!, errand!.objectives[5]!];
  const point = strongbox.locations[0]!;
  if (point._tag !== "Point") throw new Error("Expected an indoor point");
  const upstairs = Schema.decodeSync(FloorId)("upstairs");
  const above = Schema.decodeSync(WorldPosition)({ ...point.position, z: point.position.z + 1 });
  const quest = {
    ...errand!,
    objectives: [
      strongbox,
      {
        ...door,
        textStringId: strongbox.textStringId,
        locations: [
          { ...point, position: { ...point.position } },
          { ...point, floorId: upstairs },
          { ...point, position: above },
        ],
      },
      { ...errand!.objectives[3]!, locations: [point] },
    ],
  };
  const label = "Find the strongbox in the vault.";
  expect(floorMarkers(quest, true, strings)).toEqual([
    { floorId: vaultFloor, label, position: point.position },
    { floorId: upstairs, label, position: point.position },
    { floorId: vaultFloor, label, position: above },
    { floorId: vaultFloor, label: "Wait until dusk.", position: point.position },
  ]);
});

test("the search entries are quest titles and nothing else", () => {
  expect(questEntries(index, strings)).toEqual([
    { id: Q1, text: "The Fixture Errand", kind: "quest" },
    { id: Q2, text: "The Fixture Contract", kind: "quest" },
  ]);
  expect(questEntries(index, undefined)).toEqual([]);
});
