import type BaseLayer from "ol/layer/Base";
import type VectorLayer from "ol/layer/Vector";
import OlMap from "ol/Map";
import { Projection } from "ol/proj";
import type Cluster from "ol/source/Cluster";
import View from "ol/View";
import { afterEach, expect, test, vi } from "vitest";
import type { Feature as AtlasFeature } from "../../src/data/schema.ts";
import {
  clusterMembers,
  createFeatureLayer,
  drawnClusters,
  setLayerFeatures,
  setLayerFilters,
  setLayerGrouping,
  setLayerHover,
  setLayerIndoor,
  setLayerLabels,
  pinClusterSource,
  drawOrder,
  setLayerProgress,
  setLayerSelection,
  setLayerSplitResolution,
  splitResolution,
} from "../../src/map/features.ts";
import { attachGlPins, glPinsLayer } from "../../src/map/gl/attach.ts";
import { Atlas } from "../../src/map/gl/atlas.ts";
import { WebGl2Backend } from "../../src/map/gl/webgl2.ts";
import { BUDGET_BYTES, ENTER_FADE_MS } from "../../src/map/gl/scene.ts";
import { pinStackZ } from "../../src/map/layer-order.ts";
import { monsterPinArt, monsterPinType } from "../../src/map/monsters.ts";
import { bestiary } from "../monsters/data.ts";
import { pinAt } from "../../src/map/selection.ts";
import { GL_DRAWS_PINS } from "../../src/map/zoom-frozen-layer.ts";
import { EMPTY_ALIASES } from "../../src/state/feature-progress.ts";
import { EMPTY_PROGRESS, featureProgressKey } from "../../src/state/progress-model.ts";
import type { Filters } from "../../src/state/preferences.ts";
import "../../src/index.css";
import { pinArtSet, recordImages } from "../browser.ts";
import { feature } from "../builders.ts";
import { differing, inked, mapPixels } from "./gl-pixels.ts";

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
  vi.restoreAllMocks();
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

const mount = (layers: ReadonlyArray<BaseLayer>, gl: boolean, resolution = 1, pixelRatio = 1) => {
  const target = document.createElement("div");
  target.style.cssText = `width:${SIZE}px;height:${SIZE}px;position:absolute;left:0;top:0`;
  document.body.append(target);
  const map = new OlMap({
    target,
    pixelRatio,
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
  return { map, target, detach };
};

const pixels = (map: OlMap, target: HTMLElement): Uint8ClampedArray => mapPixels(map, target, SIZE);

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

// The same pins on a GL map and on a Canvas2D one.
const pair = async (
  pins: ReadonlyArray<AtlasFeature>,
  setUp: (layer: VectorLayer<Cluster>) => void = () => {},
) => {
  const art = await pinArtSet(["NoticeBoard", "Whetstone"], [240, 240]);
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

test("a pin under the pointer answers on the GL layer as on the canvas", async () => {
  const pins = scattered(60);
  const { gl, canvas } = await pair(pins);
  for (let x = 4; x < SIZE; x += 8)
    for (let y = 4; y < SIZE; y += 8) {
      const one = pinAt(gl.map, [x, y]);
      const other = pinAt(canvas.map, [x, y]);
      expect(one === undefined ? [] : clusterMembers(one.pin), `${x},${y}`).toEqual(
        other === undefined ? [] : clusterMembers(other.pin),
      );
    }
});

test("every zoom step is grouped ahead and put on the card within the budget, and pins, filters, labels, progress and selection start it over", async () => {
  const pins = scattered(400, 400);
  const { glLayer, gl } = await pair(pins);
  const scene = glPinsLayer(gl.map)!;
  scene.flushAhead();
  const ahead = scene.stats();
  const [layer] = ahead.layers;
  // Steps from the finest zoom to the coarsest, each kept.
  expect(layer!.steps.length).toBeGreaterThan(5);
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
            entries: {
              [featureProgressKey(pins[2]!.id)]: { manual: { source: "manual", state: "found" } },
            },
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

test("a zoom to a step grouped ahead draws its kept buffer, uploading nothing", async () => {
  const pins = scattered(300, 300);
  const { gl } = await pair(pins);
  const scene = glPinsLayer(gl.map)!;
  scene.flushAhead();
  const uploads = vi.spyOn(WebGl2Backend.prototype, "createBuffer");
  const before = scene.stats().bytes;
  const view = gl.map.getView();
  view.setResolution(view.getResolution()! * 2);
  gl.map.renderSync();
  expect(uploads).not.toHaveBeenCalled();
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
  await expect.poll(() => gl.map.get(GL_DRAWS_PINS)).toBe(false);
  const reference = pixels(canvas.map, canvas.target);
  expect(differing(pixels(gl.map, gl.target), reference)).toBeLessThan(SIZE * SIZE * 0.005);
  const restored = new Promise((resolve) =>
    glCanvas.addEventListener("webglcontextrestored", resolve, { once: true }),
  );
  lose.restoreContext();
  await restored;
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
    const hit = pinAt(map, [SIZE / 2 + 4, SIZE / 2]);
    expect(hit === undefined ? [] : clusterMembers(hit.pin)).toEqual([sign.id]);
  }
});

test.each([true, false])("a re-added lower layer stays under the top hit (GL %s)", async (gl) => {
  const art = await pinArtSet(["NoticeBoard"]);
  const spot = [SIZE / 2 + 7, SIZE / 2];
  const offset = (spot[1]! * SIZE + spot[0]!) * 4;
  const stacks = [
    "map",
    "containers",
    "herbs",
    "monsters",
    "monsterPick",
    "catalogPick",
    "highlight",
  ] as const;
  const layers = stacks.map((stack, index) => {
    const { width, height } = art.symbols.get("NoticeBoard")!.map;
    const image = document.createElement("canvas");
    image.width = width;
    image.height = height;
    const ctx = image.getContext("2d")!;
    ctx.fillStyle = `rgb(${index * 30},0,0)`;
    ctx.fillRect(0, 0, width, height);
    const layer = createFeatureLayer([feature(stack, "NoticeBoard", 0, 0)], DEFAULT, {
      ...art,
      images: new Map([["NoticeBoard", image]]),
    });
    layer.setZIndex(pinStackZ(stack));
    return layer;
  });
  const { map, target } = mount(layers.toReversed(), gl);
  for (const [index, layer] of [...layers.entries()].reverse()) {
    map.removeLayer(layers[0]!);
    map.addLayer(layers[0]!);
    const drawn = pixels(map, target);
    expect(drawn[offset]).toBe(index * 30);
    expect(pinAt(map, spot)?.layer).toBe(layer);
    layer.setVisible(false);
  }
  map.renderSync();
  expect(pinAt(map, spot)).toBeUndefined();
});

test("changing the selection within a group after a zoom leaves each pin drawn once", async () => {
  const pins = [0, 1, 2].map((at) => feature(`s${at}`, "NoticeBoard", at, 0));
  const { glLayer, gl } = await pair(pins, (layer) => setLayerSelection(layer, pins[0]!.id));
  glPinsLayer(gl.map)!.flushAhead();
  gl.map.getView().setResolution(2);
  gl.map.renderSync();
  setLayerSelection(glLayer, pins[1]!.id);
  gl.map.renderSync();
  expect(drawnClusters(glLayer).flatMap(clusterMembers).toSorted()).toEqual(
    pins.map((p) => p.id).toSorted(),
  );
});

test("idle steps leave the on-screen draw and hit order alone", async () => {
  const art = await pinArtSet(["NoticeBoard", "Whetstone"]);
  const glLayer = createFeatureLayer(
    [feature("a", "NoticeBoard", 0, 0), feature("b", "Whetstone", 80, 0)],
    DEFAULT,
    art,
  );
  setLayerSplitResolution(glLayer, splitResolution(FINEST));
  const gl = mount([glLayer], true);
  const orders = () => drawnClusters(glLayer).map(drawOrder);
  const before = orders();
  glPinsLayer(gl.map)!.flushAhead();
  expect(orders()).toEqual(before);
});

test("the item view dims overlapping pins once and restores them without rebuilding", async () => {
  const pins = [0, 1].map((at) => feature(`s${at}`, "NoticeBoard", 0, 0));
  const { gl, canvas, glLayer, canvasLayer } = await pair(pins, (layer) =>
    setLayerGrouping(layer, false),
  );
  const before = pixels(gl.map, gl.target);
  const uploads = vi.spyOn(WebGl2Backend.prototype, "createBuffer");
  for (const layer of [glLayer, canvasLayer]) layer.setOpacity(0.3);
  const dimmed = pixels(gl.map, gl.target);
  const alpha = (data: Uint8ClampedArray) =>
    data.reduce((max, v, i) => (i % 4 === 3 ? Math.max(max, v) : max), 0);
  expect(alpha(pixels(canvas.map, canvas.target))).toBeCloseTo(77, -1);
  expect(alpha(dimmed)).toBeCloseTo(77, -1);
  glLayer.setOpacity(1);
  expect(differing(pixels(gl.map, gl.target), before)).toBe(0);
  expect(uploads).not.toHaveBeenCalled();
});

test.each([false, true])(
  "atlas overflow retries in the same frame and falls back if still full (%s)",
  async (persistent) => {
    const art = await pinArtSet(["NoticeBoard"]);
    const slot = Reflect.get(Atlas.prototype, "slot");
    vi.spyOn(Atlas.prototype, "slot").mockImplementation(function (this: Atlas, ...args) {
      if (persistent || this.generation === 0) {
        this.full = true;
        return undefined;
      }
      return slot.apply(this, args);
    });
    const layer = createFeatureLayer([feature("a", "NoticeBoard", 0, 0)], DEFAULT, art);
    const { map, target } = mount([layer], true);
    const scene = glPinsLayer(map)!;
    expect(scene.stats().resets).toBe(1);
    expect(map.get(GL_DRAWS_PINS)).toBe(!persistent);
    for (let i = 0; i < 3; i++) expect(inked(pixels(map, target))).toBeGreaterThan(0);
    expect(scene.stats().resets).toBe(1);
  },
);

test("a live zoom evicts distant buffers when its upload crosses the budget", async () => {
  const art = await pinArtSet(["NoticeBoard", "Whetstone"]);
  const original = Reflect.get(WebGl2Backend.prototype, "createBuffer");
  vi.spyOn(WebGl2Backend.prototype, "createBuffer").mockImplementation(function (
    this: WebGl2Backend,
    ...args
  ) {
    const buffer = original.apply(this, args);
    Object.defineProperty(buffer, "bytes", { value: Math.floor(BUDGET_BYTES * 0.6) });
    return buffer;
  });
  const layer = createFeatureLayer(scattered(2), DEFAULT, art);
  setLayerSplitResolution(layer, splitResolution(FINEST));
  const { map, target } = mount([layer], true);
  map.getView().setResolution(0.5);
  expect(inked(pixels(map, target))).toBeGreaterThan(0);
  const scene = glPinsLayer(map)!;
  expect(scene.stats().bytes).toBeLessThanOrEqual(BUDGET_BYTES);
  scene.flushAhead();
  expect(scene.stats().bytes).toBeLessThanOrEqual(BUDGET_BYTES);
  expect(scene.stats().layers[0]!.steps).toEqual([0.5]);
});

test("a gesture pauses idle grouping, a filter replaces the job, and detach cancels it", async () => {
  const art = await pinArtSet(["NoticeBoard", "Whetstone"]);
  const callbacks = new Map<number, IdleRequestCallback>();
  let id = 0;
  vi.spyOn(window, "requestIdleCallback").mockImplementation((callback) => {
    callbacks.set(++id, callback);
    return id;
  });
  vi.spyOn(window, "cancelIdleCallback").mockImplementation((key) => {
    callbacks.delete(key);
  });
  const run = () => {
    const [key, callback] = [...callbacks][0]!;
    callbacks.delete(key);
    let left = 1;
    callback({ didTimeout: false, timeRemaining: () => left-- });
  };
  const layer = createFeatureLayer(scattered(500), DEFAULT, art);
  setLayerSplitResolution(layer, splitResolution(FINEST));
  const { map, detach } = mount([layer], true);
  const source = pinClusterSource(layer)!;
  const jobs = vi.spyOn(source, "stepGradually");
  map.getView().beginInteraction();
  run();
  expect(jobs).not.toHaveBeenCalled();
  map.getView().endInteraction(0);
  run();
  run();
  expect(jobs).toHaveBeenCalled();
  setLayerFilters(layer, { ...DEFAULT, pinTypeOverrides: { Whetstone: false } });
  map.renderSync();
  expect(callbacks.size).toBe(1);
  const scene = glPinsLayer(map)!;
  scene.flushAhead();
  for (const step of scene.stats().layers[0]!.steps) {
    const list = source.stepGradually(step);
    let next = list.next();
    while (!next.done) next = list.next();
    expect(next.value.flatMap(clusterMembers).every((id) => !id.includes("Whetstone"))).toBe(true);
  }
  map.renderSync();
  expect(callbacks.size).toBe(1);
  detach();
  expect(callbacks.size).toBe(0);
  expect(scene.stats().bytes).toBe(0);
});

test("hiding found pins, unloading progress and switching floors update drawing and hits", async () => {
  const a = feature("a", "NoticeBoard", -60, 0);
  const b = feature("b", "Whetstone", 60, 0);
  const { glLayer, gl } = await pair([a, b]);
  const scene = glPinsLayer(gl.map)!;
  const check = (visible: ReadonlyArray<AtlasFeature>) => {
    const data = pixels(gl.map, gl.target);
    for (const pin of [a, b]) {
      const x = SIZE / 2 + pin.position.x + 7;
      expect(data[((SIZE / 2) * SIZE + x) * 4 + 3]! > 0).toBe(visible.includes(pin));
      expect(pinAt(gl.map, [x, SIZE / 2]) !== undefined).toBe(visible.includes(pin));
    }
    scene.flushAhead();
  };
  check([a, b]);
  setLayerProgress(
    glLayer,
    {
      ...EMPTY_PROGRESS,
      entries: { [featureProgressKey(a.id)]: { save: { source: "save", state: "completed" } } },
    },
    EMPTY_ALIASES,
    true,
  );
  check([b]);
  setLayerProgress(glLayer, EMPTY_PROGRESS, EMPTY_ALIASES, false);
  check([a, b]);
  const levelOf = (pin: AtlasFeature) => ({
    plan: "house",
    building: true,
    unpictured: false,
    levelNumbers: [1, 2],
    level: pin === a ? 0 : 1,
    number: pin === a ? 1 : 2,
    place: "ground" as const,
  });
  for (const level of [0, 1, 0]) {
    setLayerIndoor(glLayer, { levelOf, shown: new Map([["house", level]]) });
    // The pin a level shows fades in first.
    await new Promise((resolve) => setTimeout(resolve, ENTER_FADE_MS + 20));
    check([level === 0 ? a : b]);
  }
});

test("the atlas accepts four pages, reuses existing slots and reports overflow", () => {
  const backend = new WebGl2Backend(
    () => {},
    () => {},
  );
  try {
    const upload = vi.spyOn(backend, "writeAtlas").mockImplementation(() => {});
    const atlas = new Atlas(backend);
    const images = Array.from({ length: 5 }, () => {
      const image = document.createElement("canvas");
      image.width = 1024;
      image.height = 1024;
      return image;
    });
    const slot = (i: number) => atlas.slot(images[i]!, [0, 0, 1024, 1024], 1024, 1024);
    expect(images.map((_, i) => slot(i)?.page)).toEqual([0, 1, 2, 3, undefined]);
    expect(atlas.full).toBe(true);
    expect(slot(1)?.page).toBe(1);
    expect(upload).toHaveBeenCalledTimes(4);
    atlas.reset();
    expect(slot(4)?.page).toBe(0);
    expect(atlas.full).toBe(false);
  } finally {
    backend.dispose();
  }
});

test("a new art epoch copies a changed canvas again into its own slot, once", () => {
  const backend = new WebGl2Backend(
    () => {},
    () => {},
  );
  try {
    const upload = vi.spyOn(backend, "writeAtlas").mockImplementation(() => {});
    const atlas = new Atlas(backend);
    const canvas = () => {
      const made = document.createElement("canvas");
      made.width = 8;
      made.height = 8;
      return made;
    };
    const [late, whole] = [canvas(), canvas()];
    const placed = atlas.slot(late, [0, 0, 8, 8], 8, 8);
    atlas.slot(whole, [0, 0, 8, 8], 8, 8);
    atlas.slot(new Image(8, 8), [0, 0, 8, 8], 8, 8);
    upload.mockClear();
    const changed = (each: HTMLCanvasElement) => (each === late ? 1 : 0);
    atlas.redraw(0, changed);
    expect(upload).not.toHaveBeenCalled();
    atlas.redraw(1, changed);
    atlas.redraw(1, changed);
    expect(upload).toHaveBeenCalledOnce();
    expect(upload.mock.calls[0]?.slice(0, 3)).toEqual([placed?.page, placed?.x, placed?.y]);
    expect(atlas.slot(late, [0, 0, 8, 8], 8, 8)).toBe(placed);
    const smaller = atlas.slot(late, [0, 0, 8, 8], 4, 4);
    upload.mockClear();
    atlas.redraw(2, (image) => (image === late ? 2 : 0));
    expect(
      upload.mock.calls.map(([page, x, y, source]) => ({
        page,
        x,
        y,
        width: source.width,
        height: source.height,
      })),
    ).toEqual([placed, smaller]);
    atlas.reset();
    expect(atlas.slot(whole, [0, 0, 8, 8], 8, 8)).toEqual(placed);
    upload.mockClear();
    atlas.redraw(3, (image) => (image === late ? 3 : 0));
    expect(upload).not.toHaveBeenCalled();
  } finally {
    backend.dispose();
  }
});

test("a portrait decoded with its layer off appears when the layer returns", async () => {
  const art = monsterPinArt(bestiary, 1, undefined);
  const type = monsterPinType(bestiary.entries[0]!.id);
  recordImages(
    "data:image/svg+xml," +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="red"/></svg>',
      ),
  );
  const pins = [{ ...feature("wolf", "Encounter", 0, 0), pinType: type }];
  const layer = createFeatureLayer(pins, DEFAULT, art);
  const { map, target } = mount([layer], true);
  const before = pixels(map, target);
  map.removeLayer(layer);
  map.renderSync();
  await vi.waitUntil(
    () =>
      (art.images.get(type) as HTMLCanvasElement).getContext("2d")!.getImageData(16, 16, 1, 1)
        .data[0] === 255,
  );
  map.addLayer(createFeatureLayer(pins, DEFAULT, art));
  const after = pixels(map, target);
  expect(differing(before, after)).toBeGreaterThan(200);
});

test("detach releases buffers, masks, textures and programs without the lose-context extension", async () => {
  const art = await pinArtSet(["NoticeBoard"]);
  const layer = createFeatureLayer([feature("a", "NoticeBoard", 0, 0)], DEFAULT, art);
  layer.setOpacity(0.3);
  const { map, target, detach } = mount([layer], true);
  setLayerHover(layer, drawnClusters(layer)[0]);
  map.renderSync();
  const gl = target.querySelector("canvas")!.getContext("webgl2")!;
  vi.spyOn(gl, "getExtension").mockReturnValue(null);
  const buffers = vi.spyOn(gl, "deleteBuffer");
  const textures = vi.spyOn(gl, "deleteTexture");
  const programs = vi.spyOn(gl, "deleteProgram");
  const frames = vi.spyOn(gl, "deleteFramebuffer");
  detach();
  expect(buffers.mock.calls.length).toBeGreaterThanOrEqual(3);
  expect(textures.mock.calls.length).toBeGreaterThanOrEqual(4);
  expect(programs.mock.calls.length).toBeGreaterThanOrEqual(2);
  expect(frames).toHaveBeenCalledOnce();
  expect(inked(pixels(map, target))).toBeGreaterThan(0);
});

test("a throw exposes already drawn pins without an upload or a blank frame", async () => {
  const art = await pinArtSet(["NoticeBoard"]);
  const layer = createFeatureLayer(
    [-300, -150, 0, 150, 300].map((x) => feature(String(x), "NoticeBoard", x, 0)),
    DEFAULT,
    art,
  );
  setLayerSplitResolution(layer, 0.5);
  const { map, target } = mount([layer], true);
  const uploads = vi.spyOn(WebGl2Backend.prototype, "createBuffer");
  const view = map.getView();
  view.beginInteraction();
  for (const x of [-300, -150, 0, 150, 300]) {
    view.setCenter([x, 0]);
    const data = pixels(map, target);
    expect(data[((SIZE / 2) * SIZE + SIZE / 2 + 7) * 4 + 3]).toBeGreaterThan(0);
  }
  view.endInteraction(0);
  expect(uploads).not.toHaveBeenCalled();
});
