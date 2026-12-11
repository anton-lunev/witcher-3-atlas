import Circle from "ol/geom/Circle";
import Point from "ol/geom/Point";
import type VectorLayer from "ol/layer/Vector";
import type VectorSource from "ol/source/Vector";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { FloorId, QuestId, WorldPosition } from "../../src/data/schema.ts";
import { mapMarkers, markersOnLevels, type Marker } from "../../src/quests/model.ts";
import { createObjectiveLayer, setObjectiveMarkers } from "../../src/quests/objective-layer.ts";
import { index, Q1, Q2, q1 } from "./data.ts";

const drawn = (layer: VectorLayer<VectorSource>): ReadonlyArray<string> =>
  layer
    .getSource()!
    .getFeatures()
    .map((feature) => {
      const geometry = feature.getGeometry();
      const shape =
        geometry instanceof Circle
          ? `circle ${geometry.getCenter().join(",")} r${geometry.getRadius()}`
          : geometry instanceof Point
            ? `point ${geometry.getCoordinates().join(",")}`
            : "other";
      const source = String(feature.get("source"));
      return `${source === "start" ? "start" : source.slice(-1)} ${String(feature.get("kind"))}${feature.get("conditional") === true ? " conditional" : ""} ${shape}`;
    })
    .sort();

test("only starts are on the map until a quest is chosen", () => {
  const layer = createObjectiveLayer(mapMarkers(index.quests, undefined, [], []));
  expect(drawn(layer)).toEqual(["start point point 60,-60", "start point point 80,-90"]);
});

test("a search area is a circle of its radius in metres", () => {
  const layer = createObjectiveLayer(mapMarkers(index.quests, q1, [], []));
  expect(drawn(layer)).toEqual([
    "1 point point 60,-60",
    "2 area circle 120,-80 r25",
    "3 point point 170,-170",
    "start point point 60,-60",
  ]);
});

test("a revealed quest adds its later stages, and unresolved objectives add nothing", () => {
  const layer = createObjectiveLayer([]);
  expect(drawn(layer)).toEqual([]);
  setObjectiveMarkers(layer, mapMarkers(index.quests, q1, [q1], []));
  expect(drawn(layer)).toEqual([
    "1 point point 60,-60",
    "2 area circle 120,-80 r25",
    "3 point point 170,-170",
    "5 mobile point 110,-100",
    "5 mobile point 112,-102",
    "6 point conditional point 180,-160",
    "start point point 60,-60",
  ]);
  setObjectiveMarkers(layer, mapMarkers(index.quests, undefined, [], ["secondary", "contract"]));
  expect(drawn(layer)).toEqual([]);
});

test("a marker obeys the level filter, but the chosen quest's own keep their badge", () => {
  const prison = Schema.decodeSync(FloorId)("prison.1");
  const cell = Schema.decodeSync(FloorId)("prison.3");
  const quest = Schema.decodeSync(QuestId)(Q1);
  const other = Schema.decodeSync(QuestId)(Q2);
  const marker = (owner: QuestId, floorId: FloorId): Marker => ({
    quest: owner,
    source: "start",
    kind: "point",
    position: Schema.decodeSync(WorldPosition)({ x: 0, y: 0, z: 0 }),
    radius: 0,
    conditional: false,
    floorId,
    featureId: undefined,
  });
  const levelOf = (floor: FloorId) => ({
    plan: "prison",
    level: floor === cell ? 2 : 0,
    number: floor === cell ? 3 : 1,
    place: floor === cell ? ("above" as const) : ("ground" as const),
    building: true,
    unpictured: false,
    levelNumbers: [1, 2, 3],
  });
  const markers = [marker(quest, cell), marker(other, cell), marker(other, prison)];
  const drawnGround = new Map([["prison", 0]]);
  expect(
    markersOnLevels(markers, levelOf, drawnGround, quest).map(({ quest, floorId, level }) => [
      quest,
      floorId,
      level,
    ]),
  ).toEqual([
    [quest, cell, { number: 3, direction: "up" }],
    [other, prison, undefined],
  ]);
  // The cell's level drawn: the ground floor's marker of another quest hides in turn.
  expect(
    markersOnLevels(markers, levelOf, new Map([["prison", 2]]), quest).map(({ level }) => level),
  ).toEqual([undefined, undefined]);
  // Outdoors, a floor upstairs says so.
  expect(markersOnLevels(markers, levelOf, new Map(), undefined).map(({ level }) => level)).toEqual(
    [{ number: 3, direction: "up" }, { number: 3, direction: "up" }, undefined],
  );
});

test("setObjectiveMarkers keeps existing features intact when the markers have not changed", () => {
  const initial = mapMarkers(index.quests, q1, [q1], []);
  const layer = createObjectiveLayer(initial);
  const source = layer.getSource()!;
  const before = source.getFeatures();
  const revision = source.getRevision();
  setObjectiveMarkers(layer, mapMarkers(index.quests, q1, [q1], []));
  expect(source.getRevision()).toBe(revision);
  expect(source.getFeatures()).toEqual(before);
});
