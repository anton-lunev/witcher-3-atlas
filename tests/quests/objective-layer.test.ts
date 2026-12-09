import Circle from "ol/geom/Circle";
import Point from "ol/geom/Point";
import type VectorLayer from "ol/layer/Vector";
import type VectorSource from "ol/source/Vector";
import { expect, test } from "vitest";
import { mapMarkers } from "../../src/quests/model.ts";
import { createObjectiveLayer, setObjectiveMarkers } from "../../src/quests/objective-layer.ts";
import { index, q1 } from "./data.ts";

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
