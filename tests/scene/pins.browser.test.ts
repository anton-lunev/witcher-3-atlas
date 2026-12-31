import { Schema } from "effect";
import type BaseLayer from "ol/layer/Base";
import OlMap from "ol/Map";
import View from "ol/View";
import { expect, test, vi } from "vitest";
import { QuestId, WorldPosition } from "../../src/data/schema.ts";
import { indoorAt, plansOf } from "../../src/interiors/plans.ts";
import {
  clusterMembers,
  createFeatureLayer,
  setLayerHover,
  setLayerIndoor,
  setLayerLabels,
  setLayerSelection,
  setLayerSplitResolution,
} from "../../src/map/features.ts";
import type { Marker } from "../../src/quests/model.ts";
import { createObjectiveLayer } from "../../src/quests/objective-layer.ts";
import { createPlayerLayer, setPlayer } from "../../src/saves/player-layer.ts";
import { frameOf } from "../../src/scene/camera.ts";
import type { Dungeon } from "../../src/scene/dungeon.ts";
import { PinOverlay } from "../../src/scene/pins.ts";
import type { Filters } from "../../src/state/preferences.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";
import { feature, FIXTURE_INTERIORS, index } from "../builders.ts";

const ALL_VISIBLE: Filters = { hiddenCategories: [], hiddenExpansions: [] };
const SIZE: readonly [number, number] = [1000, 800];
const decodeQuest = Schema.decodeSync(QuestId);
const decodePos = Schema.decodeSync(WorldPosition);

function makeOverlay(
  layers: Array<BaseLayer>,
  surface: (x: number, y: number) => number,
  resolution = 1,
) {
  const view = new View({
    center: [0, 0],
    resolution,
    minResolution: 0.1,
    maxResolution: 16,
  });
  const map = new OlMap({ view, controls: [], interactions: [], layers });
  const canvas = document.createElement("canvas");
  canvas.width = SIZE[0];
  canvas.height = SIZE[1];
  const overlay = new PinOverlay(map, canvas, surface);
  return { map, view, canvas, overlay };
}

test("creatures follow individual visible monster pins on the current floor at close zoom", () => {
  const first = feature("wolf", "Monster:wolf", 0, 0);
  const layer = createFeatureLayer(
    [
      first,
      feature("herb", "Herb", 10, 0),
      feature("away", "Monster:bear", 500, 0),
      feature("below", "Monster:ghoul", -10, 0, { floorId: "underground" }),
      feature("one", "Monster:dog", 20, 0),
      feature("two", "Monster:dog", 20, 0),
    ],
    ALL_VISIBLE,
    undefined,
    false,
    false,
  );
  const { overlay, view } = makeOverlay([layer], () => 0);
  const draw = (resolution: number) => {
    view.setResolution(resolution);
    overlay.draw(
      frameOf({ x: 0, y: 0, resolution }, { turn: 0, tilt: 50 }, SIZE, () => 0),
      0,
      false,
    );
    return overlay.creatures.map((pin) => pin.id);
  };
  expect(draw(1)).toEqual([]);
  expect(draw(0.1)).toEqual([first.id]);
  layer.setVisible(false);
  expect(draw(0.1)).toEqual([]);
});

test("a large creature stays loaded when only its wings reach into the view", () => {
  const wing = feature("wing", "Monster:gryphon", 14, 0);
  const layer = createFeatureLayer([wing], ALL_VISIBLE, undefined, false, false);
  const { overlay } = makeOverlay([layer], () => 0);
  const frame = frameOf({ x: 0, y: 0, resolution: 0.02 }, { turn: 0, tilt: 50 }, SIZE, () => 0);
  overlay.draw(frame, 0, false);
  expect(overlay.creatures.map((pin) => pin.id)).toEqual([wing.id]);
  overlay.draw({ ...frame, x: -30 }, 0, false);
  expect(overlay.creatures).toEqual([]);
});

test("clusters nearby pins, splits across zoom and selection, and hits the expected pin", () => {
  const a = feature("a", "Herb", 0, 0);
  const b = feature("b", "Herb", 10, 0);
  const far = feature("c", "Shop", 200, 0);
  const layer = createFeatureLayer([a, b, far], ALL_VISIBLE, undefined, false, false);
  setLayerSplitResolution(layer, 0.5);
  const { view, overlay } = makeOverlay([layer], () => 0, 1);

  const wide = frameOf({ x: 50, y: 0, resolution: 1 }, { turn: 0, tilt: 50 }, SIZE, () => 0);
  overlay.draw(wide, 0, false);

  const groupHit = overlay.pinAt(overlay.pixelOf([5, 0]));
  expect(groupHit?.layer).toBe(layer);
  expect(clusterMembers(groupHit!.pin)).toEqual([a.id, b.id]);

  // Selecting one member splits it out of the cluster even on the same resting frame.
  setLayerSelection(layer, a.id);
  overlay.draw(wide, 0, false);
  const selectedHit = overlay.pinAt(overlay.pixelOf([0, 0]));
  expect(clusterMembers(selectedHit!.pin)).toEqual([a.id]);

  // Zooming past split resolution separates both pins even while moving.
  setLayerSelection(layer, undefined);
  view.setResolution(0.25);
  const close = frameOf({ x: 5, y: 0, resolution: 0.25 }, { turn: 0, tilt: 50 }, SIZE, () => 0);
  overlay.draw(close, 0, true);
  expect(clusterMembers(overlay.pinAt(overlay.pixelOf([0, 0]))!.pin)).toEqual([a.id]);
  expect(clusterMembers(overlay.pinAt(overlay.pixelOf([10, 0]))!.pin)).toEqual([b.id]);
});

test("holds groups on small moving pans and regroups dynamically when camera strays", () => {
  const a = feature("a", "Shop", 0, 0);
  const b = feature("b", "Shop", 20, 0);
  const layer = createFeatureLayer([a, b], ALL_VISIBLE, undefined, false, false);
  setLayerSplitResolution(layer, 0.1);
  const { view, overlay } = makeOverlay([layer], () => 0, 1);

  const start = frameOf({ x: 10, y: 0, resolution: 1 }, { turn: 0, tilt: 50 }, SIZE, () => 0);
  overlay.draw(start, 0, false);
  const initialHit = overlay.pinAt(overlay.pixelOf([10, 0]));
  expect(clusterMembers(initialHit!.pin)).toEqual([a.id, b.id]);

  // Slight zoom (< 1.4x) while moving keeps the existing group anchored at its world spot.
  view.setResolution(0.8);
  const slightlyCloser = frameOf(
    { x: 10, y: 0, resolution: 0.8 },
    { turn: 0, tilt: 50 },
    SIZE,
    () => 0,
  );
  overlay.draw(slightlyCloser, 0, true);
  const heldHit = overlay.pinAt(overlay.pixelOf([10, 0]));
  expect(heldHit?.pin).toBe(initialHit?.pin);

  // Zooming past 1.4x while moving triggers dynamic regrouping into individual pins.
  view.setResolution(0.4);
  const strayed = frameOf({ x: 10, y: 0, resolution: 0.4 }, { turn: 0, tilt: 50 }, SIZE, () => 0);
  overlay.draw(strayed, 0, true);
  expect(clusterMembers(overlay.pinAt(overlay.pixelOf([0, 0]))!.pin)).toEqual([a.id]);
  expect(clusterMembers(overlay.pinAt(overlay.pixelOf([20, 0]))!.pin)).toEqual([b.id]);
});

test("a depth tie after orbiting restores the original pin stacking order", () => {
  const left = feature("left", "RoadSign", -2, 0);
  const right = feature("right", "RoadSign", 2, 0);
  const layer = createFeatureLayer([left, right], ALL_VISIBLE, undefined, false, false);
  const { overlay } = makeOverlay([layer], () => 0);
  const target = { x: 0, y: 0, resolution: 1 };
  const angled = frameOf(target, { turn: 10, tilt: 50 }, SIZE, () => 0);
  const straight = frameOf(target, { turn: 0, tilt: 50 }, SIZE, () => 0);
  overlay.draw(angled, 10, false);
  expect(clusterMembers(overlay.pinAt(overlay.pixelOf([-2, 0]))!.pin)).toEqual([left.id]);
  overlay.draw(straight, 0, true);
  expect(clusterMembers(overlay.pinAt(overlay.pixelOf([0, 0]))!.pin)).toEqual([right.id]);
});

test("caches surface heights across frames and refreshes them on groundChanged", () => {
  const pin = feature("hill", "Shop", 0, 0);
  const layer = createFeatureLayer([pin], ALL_VISIBLE, undefined, false, false);
  let elevation = 0;
  const surface = vi.fn(() => elevation);
  const { overlay } = makeOverlay([layer], surface, 1);

  const frame = frameOf({ x: 0, y: 0, resolution: 1 }, { turn: 0, tilt: 50 }, SIZE, () => 0);
  overlay.draw(frame, 0, false);
  const initialCalls = surface.mock.calls.length;
  expect(initialCalls).toBeGreaterThan(0);

  // Idle redraw on the same frame and moving redraws reuse cached surface heights.
  overlay.draw(frame, 0, false);
  const moved = frameOf({ x: 15, y: 0, resolution: 1 }, { turn: 0, tilt: 50 }, SIZE, () => 0);
  overlay.draw(moved, 0, true);
  expect(surface.mock.calls.length).toBe(initialCalls);

  // groundChanged invalidates cached heights so the pin moves to the updated elevation.
  elevation = 120;
  overlay.groundChanged();
  overlay.draw(frame, 0, false);
  expect(surface.mock.calls.length).toBeGreaterThan(initialCalls);
  const hitAfter = overlay.pinAt(overlay.pixelOf([0, 0]));
  expect(clusterMembers(hitAfter!.pin)).toEqual([pin.id]);
});

test("filters pins and quest marks by dungeon floor and restores surface on exit", async () => {
  const interiors = index(FIXTURE_INTERIORS);
  const cavePlan = plansOf(interiors).find((plan) => plan.id === "cave")!;
  const entrance = cavePlan.entrances.find((e) => e.featureId.endsWith("fixture_cave_mouth"))!;
  const floorId = cavePlan.floors[0]!.id;
  const outside = feature("outside", "Shop", entrance.position.x + 12, entrance.position.y);
  const inside = feature("inside", "Shop", entrance.position.x - 12, entrance.position.y, {
    floorId,
  });
  const mouth = feature("fixture_cave_mouth", "Entrance", entrance.position.x, entrance.position.y);

  const pinLayer = createFeatureLayer(
    [outside, inside, mouth],
    ALL_VISIBLE,
    undefined,
    false,
    false,
  );
  setLayerIndoor(pinLayer, {
    levelOf: (pin) => indoorAt(interiors, pin.floorId),
    shown: new Map([[cavePlan.id, entrance.level]]),
  });

  const art = await pinArtSet(["QuestAvailable", "Shop", "Entrance"]);
  const startIn: Marker = {
    quest: decodeQuest("q-in"),
    source: "start",
    kind: "point",
    position: decodePos({ x: entrance.position.x, y: entrance.position.y + 15, z: 0 }),
    radius: 0,
    conditional: false,
    found: false,
    pin: "QuestAvailable",
    questType: "main",
    floorId: undefined,
    featureId: undefined,
  };
  const startOut: Marker = {
    quest: decodeQuest("q-out"),
    source: "start",
    kind: "point",
    position: decodePos({ x: entrance.position.x + 80, y: entrance.position.y, z: 0 }),
    radius: 0,
    conditional: false,
    found: false,
    pin: "QuestAvailable",
    questType: "main",
    floorId: undefined,
    featureId: undefined,
  };
  const questLayer = createObjectiveLayer([startIn, startOut], art);

  const { overlay } = makeOverlay([pinLayer, questLayer], () => 0, 0.25);
  const frame = frameOf(
    { x: entrance.position.x, y: entrance.position.y, resolution: 0.25 },
    { turn: 0, tilt: 50 },
    SIZE,
    () => 0,
  );

  const dungeonFloor: Dungeon = {
    plan: cavePlan,
    level: entrance.level,
    mesh: {
      points: new Float32Array(),
      normals: new Int8Array(),
      indices: new Uint32Array(),
      bounds: [
        entrance.position.x - 40,
        entrance.position.y - 40,
        entrance.position.x + 40,
        entrance.position.y + 40,
      ],
      contains: (x, y) => Math.hypot(x - entrance.position.x, y - entrance.position.y) < 30,
      edge: (x, y) => Math.hypot(x - entrance.position.x, y - entrance.position.y) - 30,
    },
  };

  overlay.setDungeon(dungeonFloor);
  overlay.draw(frame, 0, false);

  expect(overlay.pinAt(overlay.pixelOf([outside.position.x, outside.position.y]))).toBeUndefined();
  expect(
    clusterMembers(overlay.pinAt(overlay.pixelOf([inside.position.x, inside.position.y]))!.pin),
  ).toEqual([inside.id]);
  expect(
    clusterMembers(overlay.pinAt(overlay.pixelOf([mouth.position.x, mouth.position.y]))!.pin),
  ).toEqual([mouth.id]);
  expect(
    overlay.startAt(overlay.pixelOf([startIn.position.x, startIn.position.y]))?.start.get("quest"),
  ).toBe(startIn.quest);
  expect(
    overlay.startAt(overlay.pixelOf([startOut.position.x, startOut.position.y])),
  ).toBeUndefined();

  // Leaving the dungeon restores surface pins and marks.
  overlay.setDungeon(undefined);
  overlay.draw(frame, 0, false);
  expect(
    clusterMembers(overlay.pinAt(overlay.pixelOf([outside.position.x, outside.position.y]))!.pin),
  ).toEqual([outside.id]);
  expect(
    overlay
      .startAt(overlay.pixelOf([startOut.position.x, startOut.position.y]))
      ?.start.get("quest"),
  ).toBe(startOut.quest);
});

test("a harbour and its signpost share one clickable destination name", () => {
  const sign = feature("sign", "RoadSign", -100, 0);
  const harbour = feature("harbour", "Harbor", 100, 0);
  const layer = createFeatureLayer([harbour, sign], ALL_VISIBLE, undefined, false, true);
  setLayerLabels(
    layer,
    new Map([
      [sign.id, "The Coast"],
      [harbour.id, "COAST!"],
    ]),
  );
  const { overlay } = makeOverlay([layer], () => 0);
  const frame = frameOf({ x: 0, y: 0, resolution: 1 }, { turn: 0, tilt: 50 }, SIZE, () => 0);
  overlay.draw(frame, 0, false);

  const destinations = new Set<string>();
  for (let x = 0; x < SIZE[0]; x += 8) {
    for (let y = 0; y < SIZE[1]; y += 8) {
      const hit = overlay.nameAt([x, y]);
      if (hit) for (const id of clusterMembers(hit)) destinations.add(id);
    }
  }
  expect([...destinations]).toEqual([sign.id]);
});

test("places labels with active hover priority and restores player rotation after draw", () => {
  const signA = feature("a", "RoadSign", 0, 0);
  const signB = feature("b", "RoadSign", 4, 0);
  const layer = createFeatureLayer([signA, signB], ALL_VISIBLE, undefined, false, true);
  setLayerLabels(
    layer,
    new Map([
      [signA.id, "Hierarch Square"],
      [signB.id, "Glory Gate"],
    ]),
  );

  const playerLayer = createPlayerLayer();
  setPlayer(playerLayer, { x: 40, y: 0, yaw: 30 }, undefined, "Geralt");
  const playerFeature = playerLayer.getSource()!.getFeatures()[0]!;
  const playerStyle = playerFeature.getStyle();
  const initialRotation =
    typeof playerStyle === "object" && playerStyle !== null && !Array.isArray(playerStyle)
      ? playerStyle.getImage()?.getRotation()
      : undefined;

  const { overlay } = makeOverlay([layer, playerLayer], () => 0, 0.5);
  const frame = frameOf({ x: 0, y: 0, resolution: 0.5 }, { turn: 45, tilt: 50 }, SIZE, () => 0);
  overlay.draw(frame, 45, false);

  // Player image rotation is restored after applying the camera turn.
  const afterRotation =
    typeof playerStyle === "object" && playerStyle !== null && !Array.isArray(playerStyle)
      ? playerStyle.getImage()?.getRotation()
      : undefined;
  expect(afterRotation).toBe(initialRotation);

  // Hovering the second signpost promotes its label to active on the same resting frame.
  const hitB = overlay.pinAt(overlay.pixelOf([4, 0]));
  expect(hitB).toBeDefined();
  setLayerHover(layer, hitB!.pin);
  overlay.draw(frame, 45, false);
  const [px = 0, py = 0] = overlay.pixelOf([4, 0]);
  const named = overlay.nameAt([px, py + 32]);
  expect(named).toBe(hitB!.pin);
});
