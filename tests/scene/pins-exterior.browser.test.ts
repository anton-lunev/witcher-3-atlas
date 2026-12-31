import { Schema } from "effect";
import OlMap from "ol/Map";
import View from "ol/View";
import { expect, test } from "vitest";
import { ObjectiveId, QuestId, WorldPosition, type Feature } from "../../src/data/schema.ts";
import {
  clusterMembers,
  createFeatureLayer,
  setLayerHover,
  setLayerLabels,
  setLayerSelection,
  setLayerSplitResolution,
} from "../../src/map/features.ts";
import { pinArtLoaded, type MapArt, type MapSymbol } from "../../src/map/pin-art.ts";
import type { Marker } from "../../src/quests/model.ts";
import { createObjectiveLayer } from "../../src/quests/objective-layer.ts";
import { frameOf } from "../../src/scene/camera.ts";
import { PinOverlay } from "../../src/scene/pins.ts";
import type { Filters } from "../../src/state/preferences.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";

const ALL_VISIBLE: Filters = { hiddenCategories: [], hiddenExpansions: [] };
const SIZE: readonly [number, number] = [1000, 800];
const decodeObjective = Schema.decodeSync(ObjectiveId);
const decodeQuest = Schema.decodeSync(QuestId);
const decodePos = Schema.decodeSync(WorldPosition);

function makeOverlay(
  layers: Array<ReturnType<typeof createFeatureLayer> | ReturnType<typeof createObjectiveLayer>>,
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
  const overlay = new PinOverlay(map, canvas, () => 0);
  return { map, view, canvas, overlay };
}

test("packs exterior sprites and labels into shared atlas pages and handles async canvas art updates", async () => {
  const baseArt = await pinArtSet(["Herb", "RoadSign", "QuestAvailable"]);
  const dynamicCanvas = document.createElement("canvas");
  dynamicCanvas.width = 32;
  dynamicCanvas.height = 32;
  const dctx = dynamicCanvas.getContext("2d")!;
  dctx.fillStyle = "#112233";
  dctx.fillRect(0, 0, 32, 32);

  const customArt: MapArt = {
    symbols: new Map<string, MapSymbol>([
      ...baseArt.symbols,
      [
        "Monster:test",
        {
          viewBox: [-160, -160, 320, 320],
          map: { width: 32, height: 32, anchor: [16, 16] },
        },
      ],
    ]),
    images: new Map<string, HTMLImageElement | HTMLCanvasElement>([
      ...baseArt.images,
      ["Monster:test", dynamicCanvas],
    ]),
    glow: baseArt.glow,
  };

  const pins: Array<Feature> = [
    feature("m1", "Monster:test", 0, 0),
    feature("m2", "Monster:test", 6, 0),
    feature("rs1", "RoadSign", 120, 0),
    feature("h1", "Herb", -100, 0),
    feature("h2", "Herb", -94, 0),
  ];
  const layer = createFeatureLayer(pins, ALL_VISIBLE, customArt, false, true);
  setLayerLabels(layer, new Map([[pins[2]!.id, "Hierarch Square"]]));
  setLayerSplitResolution(layer, 0.1);

  const { canvas, overlay } = makeOverlay([layer], 1);
  const ctx = canvas.getContext("2d")!;
  const sources = new Set<unknown>();
  const origDrawImage = ctx.drawImage.bind(ctx);
  // Track unique image sources passed to the main 2D canvas without asserting pixels or styles.
  ctx.drawImage = ((...args: Parameters<typeof ctx.drawImage>) => {
    sources.add(args[0]);
    return origDrawImage(...args);
  }) as typeof ctx.drawImage;

  const frame = frameOf({ x: 0, y: 0, resolution: 1 }, { turn: 0, tilt: 52 }, SIZE, () => 0);
  overlay.draw(frame, 0, false);

  // All pin sprites, composite clusters, and place labels blit from a single atlas page.
  expect(sources.size).toBe(1);
  expect(clusterMembers(overlay.pinAt(overlay.pixelOf([3, 0]))!.pin)).toEqual([
    pins[0]!.id,
    pins[1]!.id,
  ]);
  expect(clusterMembers(overlay.pinAt(overlay.pixelOf([-97, 0]))!.pin)).toEqual([
    pins[3]!.id,
    pins[4]!.id,
  ]);

  // Updating async canvas art and bumping pinArtLoaded keeps atlas blits valid on redraw.
  dctx.fillStyle = "#ccaa44";
  dctx.fillRect(0, 0, 32, 32);
  pinArtLoaded(dynamicCanvas);
  sources.clear();
  overlay.draw(frame, 0, false);
  expect(sources.size).toBe(1);

  // Canvas resize / pixel ratio change resets and rebuilds the atlas cleanly.
  canvas.width = SIZE[0] * 2;
  canvas.height = SIZE[1] * 2;
  sources.clear();
  overlay.draw(frame, 0, false);
  expect(sources.size).toBe(1);
});

test("pinAt lazy spatial grid matches linear hits, tie-breaks top pin, and resets across draws", async () => {
  const art = await pinArtSet(["Herb", "RoadSign"]);
  // Over 64 visible pins so repeated pinAt queries activate the lazy screen-space grid.
  const pins: Array<Feature> = [];
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 9; col++) {
      pins.push(feature(`p_${row}_${col}`, "RoadSign", (col - 4) * 70, (row - 4) * 70));
    }
  }
  const bottom = feature("overlap_bottom", "RoadSign", 0, 0);
  const top = feature("overlap_top", "RoadSign", 0, 0);
  const baseLayer = createFeatureLayer([...pins, bottom], ALL_VISIBLE, art, false, false);
  const topLayer = createFeatureLayer([top], ALL_VISIBLE, art, false, false);
  baseLayer.setZIndex(1);
  topLayer.setZIndex(2);
  setLayerSplitResolution(baseLayer, 10);
  setLayerSplitResolution(topLayer, 10);

  const { overlay } = makeOverlay([baseLayer, topLayer], 1);
  const frame = frameOf({ x: 0, y: 0, resolution: 1 }, { turn: 0, tilt: 52 }, SIZE, () => 0);
  overlay.draw(frame, 0, false);

  // First call (linear scan) and subsequent calls (spatial grid) agree on every pin and tie-break.
  const overlapPx = overlay.pixelOf([0, 0]);
  const firstHit = overlay.pinAt(overlapPx);
  expect(clusterMembers(firstHit!.pin)).toEqual([top.id]);
  expect(firstHit!.layer).toBe(topLayer);

  const gridHit = overlay.pinAt(overlapPx);
  expect(clusterMembers(gridHit!.pin)).toEqual([top.id]);
  expect(gridHit!.layer).toBe(topLayer);

  for (const sample of [pins[0]!, pins[39]!, pins[80]!]) {
    const px = overlay.pixelOf([sample.position.x, sample.position.y]);
    const hit = overlay.pinAt(px);
    expect(hit).toBeDefined();
    expect(clusterMembers(hit!.pin)).toContain(sample.id);
  }

  // After panning, the hit grid resets and resolves pins at their new screen pixels.
  const panned = frameOf({ x: 140, y: 0, resolution: 1 }, { turn: 0, tilt: 52 }, SIZE, () => 0);
  overlay.draw(panned, 0, true);
  const shiftedPx = overlay.pixelOf([pins[80]!.position.x, pins[80]!.position.y]);
  expect(clusterMembers(overlay.pinAt(shiftedPx)!.pin)).toContain(pins[80]!.id);
  expect(clusterMembers(overlay.pinAt(shiftedPx)!.pin)).toContain(pins[80]!.id);
});

test("startAt uses cached start hit bounds and nameAt tracks shown and active labels while moving", async () => {
  const art = await pinArtSet(["RoadSign", "QuestAvailable"]);
  const signA = feature("sign_a", "RoadSign", -60, 0);
  const signB = feature("sign_b", "RoadSign", -58, 0);
  const pinLayer = createFeatureLayer([signA, signB], ALL_VISIBLE, art, false, true);
  setLayerLabels(
    pinLayer,
    new Map([
      [signA.id, "Oxenfurt Gate"],
      [signB.id, "Tretogor Gate"],
    ]),
  );

  const startMarker: Marker = {
    quest: decodeQuest("q-start"),
    source: "start",
    kind: "point",
    position: decodePos({ x: 120, y: 0, z: 0 }),
    radius: 0,
    conditional: false,
    found: false,
    pin: "QuestAvailable",
    questType: "main",
    floorId: undefined,
    featureId: undefined,
  };
  const objectiveMarker: Marker = {
    quest: decodeQuest("q-obj"),
    source: decodeObjective("objective-1"),
    kind: "point",
    position: decodePos({ x: 220, y: 0, z: 0 }),
    radius: 0,
    conditional: false,
    found: false,
    questType: "main",
    floorId: undefined,
    featureId: undefined,
  };
  const questLayer = createObjectiveLayer([startMarker, objectiveMarker], art);

  const { overlay } = makeOverlay([pinLayer, questLayer], 0.5);
  const frame = frameOf({ x: 40, y: 0, resolution: 0.5 }, { turn: 0, tilt: 52 }, SIZE, () => 0);
  overlay.draw(frame, 0, false);

  // Start marker hits; non-start objective does not hit startAt; empty space misses.
  const startPx = overlay.pixelOf([120, 0]);
  expect(overlay.startAt(startPx)?.start.get("quest")).toBe(startMarker.quest);
  expect(overlay.startAt(overlay.pixelOf([220, 0]))).toBeUndefined();
  expect(overlay.startAt([10, 10])).toBeUndefined();

  // Selecting the occluded signpost promotes its label even on a moving frame.
  setLayerSelection(pinLayer, signB.id);
  const movingFrame = frameOf(
    { x: 45, y: 0, resolution: 0.5 },
    { turn: 0, tilt: 52 },
    SIZE,
    () => 0,
  );
  overlay.draw(movingFrame, 0, true);
  const [bx = 0, by = 0] = overlay.pixelOf([-58, 0]);
  const hitB = overlay.pinAt([bx, by]);
  expect(hitB).toBeDefined();
  expect(overlay.nameAt([bx, by + 32])).toBe(hitB!.pin);

  // Hovering signA promotes signA's label while moving as well.
  setLayerSelection(pinLayer, undefined);
  const hitA = overlay.pinAt(overlay.pixelOf([-60, 0]));
  setLayerHover(pinLayer, hitA!.pin);
  overlay.draw(movingFrame, 0, true);
  const [ax = 0, ay = 0] = overlay.pixelOf([-60, 0]);
  expect(overlay.nameAt([ax, ay + 32])).toBe(hitA!.pin);
});
