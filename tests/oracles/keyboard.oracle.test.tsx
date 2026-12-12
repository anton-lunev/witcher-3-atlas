// N and Shift+N follow the centres drawn on the map (docs/ui.md §6.12).
// Read the geometry used by the renderer independently of the spatial queries used by the keys.
import { Schema } from "effect";
import fc from "fast-check";
import Point from "ol/geom/Point";
import { expect, test } from "vitest";
import { QuestId, WorldPosition } from "../../src/data/schema.ts";
import { coveredBoxes } from "../../src/interiors/go-inside.ts";
import {
  clusterMembers,
  createFeatureLayer,
  setLayerGrouping,
  setLayerIndoor,
  setLayerSelection,
  spreadPins,
} from "../../src/map/features.ts";
import { pinsInExtent, startsInExtent, stepPin } from "../../src/map/selection.ts";
import { createObjectiveLayer, startPinStyle } from "../../src/quests/objective-layer.ts";
import type { Marker } from "../../src/quests/model.ts";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";
import { scene, scenes } from "./map-scene.ts";

const art = await pinArtSet(["QuestAvailable"], [360, 360]);
const filters = { hiddenCategories: [], hiddenExpansions: [] };
const quest = Schema.decodeSync(QuestId)("A0000000-00000000-00000000-00000001");
const marker = (x: number, y: number, area = false): Marker => ({
  quest,
  source: "start",
  kind: area ? "area" : "point",
  position: Schema.decodeSync(WorldPosition)({ x, y, z: 0 }),
  radius: area ? 12 : 0,
  conditional: false,
  floorId: undefined,
  featureId: undefined,
  pin: "QuestAvailable",
});

const resolution = fc.constantFrom(0.5, 1, 2);

test("both directions visit every uncovered stop once in screen order and wrap", () => {
  // Read the grid by rows. Reversing the source order must not reverse a row.
  const grid = fc.record({
    resolution,
    cells: fc.subarray([0, 1, 2, 3, 4, 5, 6, 7, 8]),
    edge: fc.constantFrom(0, 79, 80, 200, 320, 400),
    journal: fc.boolean(),
    control: fc.boolean(),
  });
  for (const h of scenes(grid, 64)) {
    const rows = h.cells.map((cell) => {
      const px = 80 + 120 * (cell % 3);
      const py = 80 + 120 * Math.floor(cell / 3);
      const x = (px - 200) * h.resolution;
      const y = (200 - py) * h.resolution;
      const pin = feature(String(cell), "NoticeBoard", x, y);
      return { px, pin, start: marker(x, y), isStart: cell === 2 || cell === 6 };
    });
    const pins = createFeatureLayer(
      rows
        .filter((row) => !row.isStart)
        .map((row) => row.pin)
        .reverse(),
      filters,
      undefined,
    );
    const marks = createObjectiveLayer(
      rows
        .filter((row) => row.isStart)
        .map((row) => row.start)
        .reverse(),
      art,
    );
    const { map, dispose } = scene([pins, marks], h.resolution);
    const panel = document.createElement("div");
    panel.setAttribute(h.control ? "data-label-cover" : "data-map-cover", "left");
    panel.style.cssText = `position:absolute;left:0;top:0;width:${h.edge}px;height:400px`;
    document.body.append(panel);
    try {
      const expected = [
        ...new Set(
          rows
            .filter((row) => row.px > h.edge && !(row.isStart && h.journal))
            .map((row) => (row.isStart ? `start:${quest}` : row.pin.id)),
        ),
      ];
      for (const direction of [1, -1] as const) {
        const order = direction === 1 ? expected : expected.toReversed();
        let current: string | undefined;
        for (const key of [...order, order[0]]) {
          const result = stepPin(
            map,
            coveredBoxes(map),
            h.journal ? quest : undefined,
            current,
            direction,
          );
          expect(result?.stop.key, JSON.stringify(h)).toBe(key);
          if (key !== undefined) {
            expect(result?.total).toBe(order.length);
            expect(result?.index).toBe(expected.indexOf(key));
          }
          current = result?.stop.key;
        }
      }
    } finally {
      panel.remove();
      dispose();
    }
  }
});

test("changing floors keeps only the drawn level and the selected pin in the walk", () => {
  const ground = feature("ground", "NoticeBoard", -80, 0, { floorId: "house.1" });
  const upper = feature("upper", "NoticeBoard", 80, 0, { floorId: "house.2" });
  const house = { plan: "house", building: true, unpictured: false, levelNumbers: [1, 2] };
  for (const history of scenes(
    fc.array(fc.constantFrom(0, 1), { minLength: 2, maxLength: 6 }),
    12,
  )) {
    const pins = createFeatureLayer([upper, ground], filters, undefined);
    const { map, dispose } = scene([pins]);
    try {
      for (const level of history) {
        setLayerIndoor(pins, {
          levelOf: (pin) =>
            pin.id === ground.id
              ? { ...house, level: 0, number: 1, place: "ground" }
              : { ...house, level: 1, number: 2, place: "above" },
          shown: new Map([["house", level]]),
        });
        const shown = level === 0 ? ground : upper;
        const other = level === 0 ? upper : ground;
        for (const selected of [other.id, undefined]) {
          setLayerSelection(pins, selected);
          map.renderSync();
          const result = stepPin(map, [], undefined, selected, 1);
          expect(result?.stop.key).toBe(shown.id);
          expect(result?.total).toBe(selected === undefined ? 1 : 2);
        }
      }
    } finally {
      dispose();
    }
  }
});

test("a quest start is a stop exactly when its nudged centre lies in view", () => {
  let entered = 0;
  for (const h of scenes(
    fc.record({ resolution, x: fc.integer({ min: 180, max: 245 }), area: fc.boolean() }),
    48,
  )) {
    const x = h.x * h.resolution;
    const pins = createFeatureLayer(
      [feature("a", "NoticeBoard", x, 0), feature("b", "NoticeBoard", x, 0)],
      filters,
      undefined,
    );
    const marks = createObjectiveLayer([marker(x, 0, h.area)], art);
    const { map, view, dispose } = scene([pins, marks], h.resolution);
    try {
      const start = marks.getSource()!.getFeatures()[0]!;
      const drawn = startPinStyle(marks, start)!.getGeometryFunction()(start);
      expect(drawn).toBeInstanceOf(Point);
      const [cx, cy] = (drawn as Point).getCoordinates();
      const [px] = map.getPixelFromCoordinate([cx!, cy!]);
      const visible = px! <= 400;
      if (visible && h.x > 200 && !h.area) entered++;
      expect(startsInExtent(map, view.calculateExtent(map.getSize())), JSON.stringify(h)).toEqual(
        visible ? [{ quest, position: { x: cx, y: cy } }] : [],
      );
      if (visible && h.x > 200) {
        expect(stepPin(map, [], undefined, undefined, 1)?.stop.key).toBe(`start:${quest}`);
        expect(stepPin(map, [[px!, 0, 400, 400]], undefined, undefined, 1)).toBeUndefined();
      }
    } finally {
      dispose();
    }
  }
  expect(entered).toBeGreaterThan(0);
});

test("pins spread across an edge are stops at the spots where they are drawn", () => {
  for (const h of scenes(fc.record({ resolution, x: fc.integer({ min: 195, max: 205 }) }))) {
    const x = h.x * h.resolution;
    const pins = createFeatureLayer(
      [feature("a", "NoticeBoard", x, 0), feature("b", "NoticeBoard", x, 0)],
      filters,
      undefined,
    );
    setLayerGrouping(pins, false);
    const { map, view, dispose } = scene([pins], h.resolution);
    try {
      const pile = pins.getSource()!.getFeatures();
      const [inside] = spreadPins(
        pins,
        pile,
        [
          [x - 36 * h.resolution, 0],
          [x + 36 * h.resolution, 0],
        ],
        h.resolution,
      );
      const actual = pinsInExtent(map, view.calculateExtent(map.getSize()));
      expect(
        actual.map((pin) => pin.id),
        JSON.stringify(h),
      ).toEqual(clusterMembers(inside!));
      const id = clusterMembers(inside!)[0]!;
      setLayerSelection(pins, id);
      map.renderSync();
      const step = stepPin(map, [[380, 0, 400, 400]], undefined, id, -1);
      expect(step?.stop.key).toBe(id);
      expect(step?.total).toBe(1);
      expect(step?.stop.position).toEqual({ x: x - 36 * h.resolution, y: 0 });
    } finally {
      dispose();
    }
  }
});
