import type { FeatureLike } from "ol/Feature";
import type BaseLayer from "ol/layer/Base";
import type VectorLayer from "ol/layer/Vector";
import OlMap from "ol/Map";
import { Projection } from "ol/proj";
import type Cluster from "ol/source/Cluster";
import View from "ol/View";
import { afterEach, expect, test } from "vitest";
import type { Feature as AtlasFeature } from "../../src/data/schema.ts";
import {
  clusterMembers,
  createFeatureLayer,
  drawnClusters,
  setLayerFeatures,
  setLayerFilters,
  setLayerGrouping,
  setLayerHover,
  setLayerLabels,
  setLayerProgress,
  setLayerSelection,
  setLayerSplitResolution,
  spreadPins,
  splitResolution,
} from "../../src/map/features.ts";
import { attachGlPins, glPinsLayer } from "../../src/map/gl/attach.ts";
import { BUDGET_BYTES } from "../../src/map/gl/scene.ts";
import { GLIDE_MS } from "../../src/map/pin-motion.ts";
import { pinAt } from "../../src/map/selection.ts";
import { GL_DRAWS_PINS } from "../../src/map/zoom-frozen-layer.ts";
import { EMPTY_ALIASES } from "../../src/state/feature-progress.ts";
import { EMPTY_PROGRESS } from "../../src/state/progress-model.ts";
import type { Filters } from "../../src/state/preferences.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";

const DEFAULT: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] };
const SIZE = 300;
const FINEST = 0.25;
const COARSEST = 8;

const mounted: Array<{
  readonly map: OlMap;
  readonly target: HTMLElement;
  readonly detach: () => void;
}> = [];
afterEach(() => {
  for (const { map, target, detach } of mounted.splice(0)) {
    detach();
    map.setTarget(undefined);
    target.remove();
  }
});

// Pins of two kinds over the view, from a fixed seed, so some stand alone and some group.
const scattered = (count: number, reach = 130): ReadonlyArray<AtlasFeature> => {
  let seed = 7;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: count }, (_, at) =>
    feature(
      `p${at}`,
      at % 3 === 0 ? "Whetstone" : "NoticeBoard",
      Math.round((next() * 2 - 1) * reach),
      Math.round((next() * 2 - 1) * reach),
    ),
  );
};

const mount = (layers: ReadonlyArray<BaseLayer>, gl: boolean, resolution = 1) => {
  const target = document.createElement("div");
  target.style.cssText = `width:${SIZE}px;height:${SIZE}px;position:absolute;left:0;top:0`;
  document.body.append(target);
  const map = new OlMap({
    target,
    pixelRatio: 1,
    controls: [],
    interactions: [],
    layers: [...layers],
    view: new View({
      projection: new Projection({
        code: "atlas:test",
        units: "m",
        extent: [-512, -512, 512, 512],
      }),
      center: [0, 0],
      resolution,
      minResolution: FINEST,
      maxResolution: COARSEST,
    }),
  });
  const detach = gl ? attachGlPins(map) : () => {};
  mounted.push({ map, target, detach });
  map.renderSync();
  return { map, target };
};

// The map's canvases composed as the page shows them, read in the task that drew them, since
// a WebGL canvas without preserveDrawingBuffer is cleared once the page composites it.
const pixels = (map: OlMap, target: HTMLElement): Uint8ClampedArray => {
  map.renderSync();
  const out = new OffscreenCanvas(SIZE, SIZE).getContext("2d")!;
  for (const canvas of target.querySelectorAll("canvas")) {
    if (canvas.width === 0) continue;
    out.drawImage(canvas, 0, 0, SIZE, SIZE);
  }
  return out.getImageData(0, 0, SIZE, SIZE).data;
};

const differing = (one: Uint8ClampedArray, other: Uint8ClampedArray): number => {
  let count = 0;
  for (let i = 0; i < one.length; i += 4) {
    const d = Math.max(
      Math.abs(one[i]! - other[i]!),
      Math.abs(one[i + 1]! - other[i + 1]!),
      Math.abs(one[i + 2]! - other[i + 2]!),
      Math.abs(one[i + 3]! - other[i + 3]!),
    );
    if (d > 24) count += 1;
  }
  return count;
};

const inked = (data: Uint8ClampedArray): number => {
  let count = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count += 1;
  return count;
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

// The same pins on a GL map and on a Canvas2D one.
const pair = async (
  pins: ReadonlyArray<AtlasFeature>,
  setUp: (layer: VectorLayer<Cluster>) => void = () => {},
) => {
  const art = await pinArtSet(["NoticeBoard", "Whetstone"]);
  const make = () => {
    const layer = createFeatureLayer(pins, DEFAULT, art);
    setLayerSplitResolution(layer, splitResolution(FINEST));
    setUp(layer);
    return layer;
  };
  const glLayer = make();
  const canvasLayer = make();
  const gl = mount([glLayer], true);
  const canvas = mount([canvasLayer], false);
  await settle();
  return { glLayer, canvasLayer, gl, canvas };
};

test("the GL layer draws the pins and group badges the Canvas2D path draws", async () => {
  const { gl, canvas } = await pair(scattered(60));
  expect(gl.map.get(GL_DRAWS_PINS)).toBe(true);
  expect(glPinsLayer(gl.map)).toBeDefined();
  expect(glPinsLayer(canvas.map)).toBeUndefined();
  const drawn = pixels(gl.map, gl.target);
  const reference = pixels(canvas.map, canvas.target);
  expect(inked(reference)).toBeGreaterThan(2000);
  expect(inked(drawn)).toBeGreaterThan(2000);
  // Within a few edge pixels: the GL layer samples the same rasters, filtered by the card.
  expect(differing(drawn, reference) / (SIZE * SIZE)).toBeLessThan(0.005);
});

test("a pin under the pointer, a hovered group and a selected pin answer and draw as on the canvas", async () => {
  const pins = scattered(60);
  const { glLayer, canvasLayer, gl, canvas } = await pair(pins);
  for (let x = 4; x < SIZE; x += 8)
    for (let y = 4; y < SIZE; y += 8) {
      const one = pinAt(gl.map, [x, y]);
      const other = pinAt(canvas.map, [x, y]);
      expect(one === undefined ? [] : clusterMembers(one.pin), `${x},${y}`).toEqual(
        other === undefined ? [] : clusterMembers(other.pin),
      );
    }
  const group = (layer: VectorLayer<Cluster>): FeatureLike =>
    drawnClusters(layer).find((cluster) => clusterMembers(cluster).length > 1)!;
  setLayerHover(glLayer, group(glLayer));
  setLayerHover(canvasLayer, group(canvasLayer));
  expect(differing(pixels(gl.map, gl.target), pixels(canvas.map, canvas.target))).toBeLessThan(
    SIZE * SIZE * 0.005,
  );
  setLayerHover(glLayer, undefined);
  setLayerHover(canvasLayer, undefined);
  const chosen = pins[4]!.id;
  setLayerSelection(glLayer, chosen);
  setLayerSelection(canvasLayer, chosen);
  const before = pixels(gl.map, gl.target);
  expect(differing(before, pixels(canvas.map, canvas.target))).toBeLessThan(SIZE * SIZE * 0.005);
  setLayerSelection(glLayer, undefined);
  // The glow is drawn: deselecting changes the picture round the pin.
  expect(differing(before, pixels(gl.map, gl.target))).toBeGreaterThan(200);
});

test("a hovered pile spreads with its leaders as on the canvas", async () => {
  const pins = [0, 1, 2].map((at) => feature(`s${at}`, "NoticeBoard", at * 2, 0));
  const { glLayer, canvasLayer, gl, canvas } = await pair(pins, (layer) =>
    setLayerGrouping(layer, false),
  );
  const spots = [
    [-30, 20],
    [0, 36],
    [30, 20],
  ];
  spreadPins(glLayer, drawnClusters(glLayer), spots, 1);
  spreadPins(canvasLayer, drawnClusters(canvasLayer), spots, 1);
  await new Promise((resolve) => setTimeout(resolve, GLIDE_MS + 100));
  pixels(gl.map, gl.target);
  pixels(canvas.map, canvas.target);
  const drawn = pixels(gl.map, gl.target);
  const reference = pixels(canvas.map, canvas.target);
  expect(differing(drawn, reference)).toBeLessThan(SIZE * SIZE * 0.005);
  // The leaders reach the middle pin's spot, above the pile: something is drawn there.
  expect(drawn[((SIZE / 2 - 18) * SIZE + SIZE / 2) * 4 + 3]).toBeGreaterThan(0);
});

test("every zoom step is grouped ahead and put on the card within the budget, and pins, filters, labels, progress and selection start it over", async () => {
  const pins = scattered(400, 400);
  const { glLayer, gl } = await pair(pins);
  const scene = glPinsLayer(gl.map)!;
  scene.flushAhead();
  const ahead = scene.stats();
  const [layer] = ahead.layers;
  // Steps from the finest zoom to the coarsest, each kept, and glides planned to the neighbours.
  expect(layer!.steps.length).toBeGreaterThan(5);
  expect(layer!.glides).toBeGreaterThan(1);
  expect(ahead.bytes).toBeGreaterThan(0);
  expect(ahead.bytes).toBeLessThanOrEqual(BUDGET_BYTES);
  const changes: ReadonlyArray<readonly [string, () => void]> = [
    [
      "filters",
      () => setLayerFilters(glLayer, { ...DEFAULT, pinTypeOverrides: { Whetstone: false } }),
    ],
    ["pins", () => setLayerFeatures(glLayer, pins.slice(0, 300))],
    ["labels", () => setLayerLabels(glLayer, new Map([[pins[0]!.id, "A name"]]))],
    ["selection", () => setLayerSelection(glLayer, pins[1]!.id)],
    [
      "progress",
      () =>
        setLayerProgress(
          glLayer,
          {
            ...EMPTY_PROGRESS,
            entries: { [pins[2]!.id]: { manual: { source: "manual", state: "found" } } },
          },
          EMPTY_ALIASES,
          true,
        ),
    ],
  ];
  for (const [name, change] of changes) {
    scene.flushAhead();
    change();
    gl.map.renderSync();
    const after = scene.stats().layers[0]!;
    expect(after.steps.length, name).toBeLessThanOrEqual(1);
    expect(inked(pixels(gl.map, gl.target)), name).toBeGreaterThan(0);
    scene.flushAhead();
    expect(scene.stats().layers[0]!.steps.length, `${name}, again`).toBeGreaterThan(5);
  }
});

test("a pin set shown again, as an indoor plan's pins at its zoom limit, finds its steps kept", async () => {
  const pins = scattered(400, 400);
  const { glLayer, canvasLayer, gl, canvas } = await pair(pins);
  const scene = glPinsLayer(gl.map)!;
  scene.flushAhead();
  const before = scene.stats().layers[0]!.steps;
  setLayerFilters(glLayer, { ...DEFAULT, pinTypeOverrides: { Whetstone: false } });
  gl.map.renderSync();
  scene.flushAhead();
  expect(scene.stats().layers[0]!.others).toBe(before.length);
  setLayerFilters(glLayer, { ...DEFAULT });
  gl.map.renderSync();
  // Back without any work ahead: the first set's steps and buffers are still there.
  expect(scene.stats().layers[0]!.steps).toEqual(before);
  setLayerFilters(canvasLayer, { ...DEFAULT, pinTypeOverrides: { Whetstone: false } });
  canvas.map.renderSync();
  setLayerFilters(canvasLayer, { ...DEFAULT });
  expect(differing(pixels(gl.map, gl.target), pixels(canvas.map, canvas.target))).toBeLessThan(
    SIZE * SIZE * 0.005,
  );
});

test("a zoom to a step grouped ahead draws its kept buffer and a planned glide, uploading nothing", async () => {
  const pins = scattered(300, 300);
  const { gl } = await pair(pins);
  const scene = glPinsLayer(gl.map)!;
  scene.flushAhead();
  const before = scene.stats().bytes;
  const view = gl.map.getView();
  view.setResolution(view.getResolution()! * 2);
  gl.map.renderSync();
  expect(scene.stats().bytes).toBe(before);
  expect(inked(pixels(gl.map, gl.target))).toBeGreaterThan(0);
});

test("a lost WebGL context hands the pins to the canvas and a restored one takes them back", async () => {
  const { gl, canvas } = await pair(scattered(60));
  const glCanvas = [...gl.target.querySelectorAll("canvas")].find(
    (each) => each.getContext("webgl2") !== null,
  )!;
  const lose = glCanvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
  lose.loseContext();
  await settle();
  expect(gl.map.get(GL_DRAWS_PINS)).toBe(false);
  const reference = pixels(canvas.map, canvas.target);
  expect(differing(pixels(gl.map, gl.target), reference)).toBeLessThan(SIZE * SIZE * 0.005);
  lose.restoreContext();
  await settle();
  await settle();
  expect(gl.map.get(GL_DRAWS_PINS)).toBe(true);
  expect(differing(pixels(gl.map, gl.target), reference)).toBeLessThan(SIZE * SIZE * 0.005);
  expect(glPinsLayer(gl.map)!.stats().bytes).toBeGreaterThan(0);
});

test("?pins=canvas or a browser without WebGL2 keeps the pins on the canvas", async () => {
  const art = await pinArtSet(["NoticeBoard"]);
  const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")!;
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    ...original,
    value(this: HTMLCanvasElement, kind: string, ...rest: Array<unknown>) {
      return kind === "webgl2" ? null : Reflect.apply(original.value, this, [kind, ...rest]);
    },
  });
  try {
    const layer = createFeatureLayer(scattered(20), DEFAULT, art);
    const { map, target } = mount([layer], true);
    expect(glPinsLayer(map)).toBeUndefined();
    expect(map.get(GL_DRAWS_PINS)).not.toBe(true);
    expect(inked(pixels(map, target))).toBeGreaterThan(0);
  } finally {
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", original);
  }
  history.replaceState(null, "", `${location.pathname}?pins=canvas`);
  try {
    const layer = createFeatureLayer(scattered(20), DEFAULT, art);
    const { map } = mount([layer], true);
    expect(glPinsLayer(map)).toBeUndefined();
  } finally {
    history.replaceState(null, "", location.pathname);
  }
});

test("a signpost draws and answers over the group under it, on the GL layer and the canvas (docs/ui.md 7.2)", async () => {
  const art = await pinArtSet(["NoticeBoard", "Whetstone", "RoadSign"]);
  const { width, height } = art.symbols.get("RoadSign")!.map;
  const red = new Image();
  red.src = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#ff0000"/></svg>`,
  )}`;
  await red.decode();
  const painted = { ...art, images: new Map([...art.images, ["RoadSign", red]]) };
  const sign = feature("sign", "RoadSign", 0, 0);
  const pins = [feature("n1", "NoticeBoard", 0, 0), feature("w", "Whetstone", 2, 0), sign];
  for (const gl of [true, false]) {
    const layer = createFeatureLayer(pins, DEFAULT, painted);
    setLayerSplitResolution(layer, splitResolution(FINEST));
    const { map, target } = mount([layer], gl, 2);
    await settle();
    const data = pixels(map, target);
    const at = ((SIZE / 2) * SIZE + SIZE / 2) * 4;
    expect([data[at], data[at + 1], data[at + 2]], gl ? "GL" : "canvas").toEqual([255, 0, 0]);
    const hit = pinAt(map, [SIZE / 2, SIZE / 2]);
    expect(hit === undefined ? [] : clusterMembers(hit.pin)).toEqual([sign.id]);
  }
});
