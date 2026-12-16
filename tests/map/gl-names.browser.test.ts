import { containsCoordinate } from "ol/extent";
import type { FeatureLike } from "ol/Feature";
import Point from "ol/geom/Point";
import KeyboardPan from "ol/interaction/KeyboardPan";
import KeyboardZoom from "ol/interaction/KeyboardZoom";
import type BaseLayer from "ol/layer/Base";
import type VectorLayer from "ol/layer/Vector";
import OlMap from "ol/Map";
import { Projection } from "ol/proj";
import type Cluster from "ol/source/Cluster";
import View from "ol/View";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import type { Feature as AtlasFeature, FeatureId } from "../../src/data/schema.ts";
import {
  clusterMembers,
  createFeatureLayer,
  refreshLayerTokens,
  setLayerFilters,
  setLayerHover,
  setLayerIndoor,
  setLayerLabels,
  setLayerProgress,
  setLayerSelection,
  setLayerSplitResolution,
  splitResolution,
} from "../../src/map/features.ts";
import { attachGlPins, glPinsLayer } from "../../src/map/gl/attach.ts";
import { NAME_FADE_MS } from "../../src/map/gl/names.ts";
import { HIGHLIGHT_PIN_LAYER_Z, NAME_DECLUTTER } from "../../src/map/layer-order.ts";
import { dimOtherPins } from "../../src/map/highlight.ts";
import { moveAndZoomTo } from "../../src/map/motion.ts";
import { GLIDE_MS } from "../../src/map/pin-motion.ts";
import { createPlaceLabels, PLACE_LABEL_OVERLAY } from "../../src/map/place-labels.ts";
import { PinStyles } from "../../src/map/symbols.ts";
import { readMapTokens, refreshWhenMapTokensReady } from "../../src/map/tokens.ts";
import { GL_DRAWS_NAMES, glNameAt } from "../../src/map/zoom-frozen-layer.ts";
import { createPlayerLayer, setPlayer } from "../../src/saves/player-layer.ts";
import { EMPTY_ALIASES } from "../../src/state/feature-progress.ts";
import { EMPTY_PROGRESS, featureProgressKey, setFound } from "../../src/state/progress-model.ts";
import type { Filters } from "../../src/state/preferences.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";

const DEFAULT: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] };
const SIZE = 400;
const FINEST = 0.125;
const COARSEST = 8;
const ART = await pinArtSet(["NoticeBoard", "Whetstone", "RoadSign"]);
// Both maps rasterise their names in the loaded face, not a fallback that the face replaces.
await document.fonts.load(`23px ${readMapTokens(document.documentElement).font}`, "Oxenfurt");
await document.fonts.ready;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const mounted: Array<{ readonly map: OlMap; readonly target: HTMLElement; detach: () => void }> =
  [];
beforeEach(async () => {
  await page.viewport(1280, 800);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await page.viewport(414, 896);
  for (const { map, target, detach } of mounted.splice(0)) {
    detach();
    map.setTarget(undefined);
    target.remove();
  }
  document.documentElement.style.removeProperty("--w3-map-label-scale");
});

// Named pins over the view from a fixed seed: signposts named at every zoom, notice boards and
// grindstones named close in, near enough to each other that some names give way.
const town = (count: number, reach = 170): ReadonlyArray<AtlasFeature> => {
  let seed = 11;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: count }, (_, at) =>
    feature(
      `n${at}`,
      at % 7 === 0 ? "RoadSign" : at % 3 === 0 ? "Whetstone" : "NoticeBoard",
      Math.round((next() * 2 - 1) * reach),
      Math.round((next() * 2 - 1) * reach),
    ),
  );
};
const WORDS = ["Oxenfurt", "Crow's Perch", "Hanged Man's Tree", "Mire", "Blackbough", "Lindenvale"];
const labelsOf = (pins: ReadonlyArray<AtlasFeature>, suffix = ""): ReadonlyMap<FeatureId, string> =>
  new Map(pins.map((pin, at) => [pin.id, `${WORDS[at % WORDS.length]} ${at}${suffix}`]));

const mount = (
  pins: ReadonlyArray<AtlasFeature>,
  gl: boolean,
  resolution = 0.5,
  ratio = 1,
  render = true,
) => {
  const target = document.createElement("div");
  target.style.cssText = `width:${SIZE}px;height:${SIZE}px;position:absolute;left:0;top:0`;
  document.body.append(target);
  const layer = createFeatureLayer(pins, DEFAULT, ART, false, true);
  setLayerSplitResolution(layer, splitResolution(FINEST));
  setLayerLabels(layer, labelsOf(pins));
  const names = createPlaceLabels(layer);
  const map = new OlMap({
    target,
    pixelRatio: ratio,
    controls: [],
    interactions: [],
    layers: [layer as BaseLayer, names.group],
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
  const restyle = () => names.restyle();
  layer.on("change", restyle);
  const entry = { map, target, detach: gl ? attachGlPins(map) : () => {} };
  mounted.push(entry);
  if (render) map.renderSync();
  return { map, target, layer, names };
};

// Renders, lets the pins' glides end, runs the placement waiting in idle time and renders again,
// as the map does at rest.
const rest = async (map: OlMap) => {
  map.renderSync();
  await wait(GLIDE_MS + 30);
  map.renderSync();
  glPinsLayer(map)?.names().flush();
  map.renderSync();
};

// Only the names whose pins lie in the view: the canvas path draws those within its render
// buffer, the GL layer those of the whole region or a view's width round it.
const inView = (map: OlMap) => {
  const extent = map.getView().calculateExtent(map.getSize());
  return (pin: FeatureLike): boolean => {
    const geometry = pin.getGeometry();
    return geometry instanceof Point && containsCoordinate(extent, geometry.getCoordinates());
  };
};
const idsOf = (map: OlMap, pins: ReadonlyArray<FeatureLike>): Array<string> =>
  pins
    .filter(inView(map))
    .flatMap((pin) => clusterMembers(pin))
    .toSorted();
// The names the canvas path draws: OpenLayers' overlap group after a frame.
const canvasPins = (map: OlMap): Array<FeatureLike> => {
  let pins: Array<FeatureLike> = [];
  map.once("postrender", ({ frameState }) => {
    pins = (frameState?.declutter?.[NAME_DECLUTTER]?.all() ?? []).map(
      ({ value }) => value as FeatureLike,
    );
  });
  map.renderSync();
  return pins;
};
const canvasNames = (map: OlMap): Array<string> => idsOf(map, canvasPins(map));
// Every name the GL layer draws, wherever its pin.
const glAll = (map: OlMap): Array<string> =>
  (glPinsLayer(map)?.names().shown() ?? []).map(({ id }) => id as string).toSorted();
// The canvas still draws the hovered or selected name.
const glNames = (map: OlMap): Array<string> =>
  idsOf(map, [
    ...(glPinsLayer(map)?.names().shown() ?? []).map(({ pin }) => pin),
    ...canvasPins(map),
  ]);

// The map's canvases composed as the page shows them, read in the task that drew them.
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

const pair = async (pins: ReadonlyArray<AtlasFeature>, resolution = 0.5, ratio = 1) => {
  const gl = mount(pins, true, resolution, ratio);
  const canvas = mount(pins, false, resolution, ratio);
  await rest(gl.map);
  await rest(canvas.map);
  return { gl, canvas };
};

test("the GL layer draws the names the canvas path draws, placed by the same rules", async () => {
  const pins = town(60);
  const { gl, canvas } = await pair(pins);
  expect(gl.map.get(GL_DRAWS_NAMES)).toBe(true);
  // The name layers under and over the pins leave their drawing to the GL layer.
  expect(canvasNames(gl.map)).toEqual([]);
  expect(glPinsLayer(gl.map)!.names().shown().length).toBeGreaterThan(0);
  for (const resolution of [0.25, 0.5, 1, 2, 4]) {
    gl.map.getView().setResolution(resolution);
    canvas.map.getView().setResolution(resolution);
    await rest(gl.map);
    const reference = canvasNames(canvas.map);
    expect(reference.length, `${resolution}`).toBeGreaterThan(0);
    expect(glNames(gl.map), `${resolution}`).toEqual(reference);
  }
});

test("names at rest look as on the canvas, at pixel ratios 1 and 2", async () => {
  for (const ratio of [1, 2]) {
    const { gl, canvas } = await pair(town(40), 0.5, ratio);
    const drawn = pixels(gl.map, gl.target);
    const reference = pixels(canvas.map, canvas.target);
    expect(inked(reference)).toBeGreaterThan(4000);
    expect(differing(drawn, reference) / (SIZE * SIZE), `ratio ${ratio}`).toBeLessThan(0.005);
  }
});

test("no name comes, goes or moves off its pin while the map moves; the landing fades them", async () => {
  const pins = town(60);
  const { gl } = await pair(pins, 1);
  const view = gl.map.getView();
  const names = glPinsLayer(gl.map)!.names();
  const before = glAll(gl.map);
  expect(before.length).toBeGreaterThan(0);
  view.beginInteraction();
  for (const [resolution, x] of [
    [0.9, 10],
    [0.7, 30],
    [0.5, 60],
    [0.3, 90],
  ] as const) {
    view.setResolution(resolution);
    view.setCenter([x, 0]);
    gl.map.renderSync();
    names.flush();
    expect(glAll(gl.map)).toEqual(before);
  }
  view.endInteraction();
  await rest(gl.map);
  // Closer in more names have room: they fade in over NAME_FADE_MS from the first frame drawn,
  // so each frame comes nearer the picture the fade ends on.
  expect(glAll(gl.map).length).toBeGreaterThan(before.length);
  expect(names.busy()).toBe(true);
  const start = pixels(gl.map, gl.target);
  await wait(NAME_FADE_MS / 2);
  const middle = pixels(gl.map, gl.target);
  await wait(NAME_FADE_MS);
  const end = pixels(gl.map, gl.target);
  expect(names.busy()).toBe(false);
  expect(differing(middle, end)).toBeLessThan(differing(start, end));
  expect(differing(start, end)).toBeGreaterThan(500);
  const after = glNames(gl.map);
  const canvas = mount(pins, false, 0.3);
  canvas.map.getView().setCenter([90, 0]);
  await rest(canvas.map);
  expect(after).toEqual(canvasNames(canvas.map));
  expect(differing(pixels(gl.map, gl.target), pixels(canvas.map, canvas.target))).toBeLessThan(
    SIZE * SIZE * 0.005,
  );
});

test("names leaving at a zoom out fade out after the landing, never during it", async () => {
  const pins = town(60);
  const { gl } = await pair(pins, 0.25);
  const view = gl.map.getView();
  const names = glPinsLayer(gl.map)!.names();
  const close = glAll(gl.map);
  view.beginInteraction();
  view.setResolution(2);
  gl.map.renderSync();
  expect(glAll(gl.map)).toEqual(close);
  view.endInteraction();
  await rest(gl.map);
  const far = glAll(gl.map);
  expect(far.length).toBeLessThan(close.length);
  // The names that left still draw, fading, in the frames right after the landing.
  expect(names.busy()).toBe(true);
  await wait(NAME_FADE_MS + 50);
  gl.map.renderSync();
  expect(names.busy()).toBe(false);
});

test("a language, a font or a filter change places and draws the names again at rest", async () => {
  const pins = town(40);
  const { gl, canvas } = await pair(pins);
  for (const change of [
    (layer: VectorLayer<Cluster>) => setLayerLabels(layer, labelsOf(pins, " (ru)")),
    (layer: VectorLayer<Cluster>) => {
      document.documentElement.style.setProperty("--w3-map-label-scale", "0.8");
      refreshLayerTokens(layer);
    },
    (layer: VectorLayer<Cluster>) =>
      setLayerFilters(layer, { ...DEFAULT, pinTypeOverrides: { NoticeBoard: false } }),
    (layer: VectorLayer<Cluster>) => setLayerSelection(layer, pins[3]!.id),
  ]) {
    change(gl.layer);
    change(canvas.layer);
    await rest(gl.map);
    await rest(canvas.map);
    expect(glNames(gl.map)).toEqual(canvasNames(canvas.map));
    expect(differing(pixels(gl.map, gl.target), pixels(canvas.map, canvas.target))).toBeLessThan(
      SIZE * SIZE * 0.005,
    );
  }
});

test("a click on a drawn name finds its pin as on the canvas, and a hovered name is drawn once", async () => {
  const pins = town(40);
  const ids = (hit: FeatureLike | undefined) => (hit === undefined ? [] : clusterMembers(hit));
  const pairs = [await pair(pins, 0.5, 2), await pair(pins)];
  for (const { gl, canvas } of pairs) {
    let found = 0;
    for (let x = 1; x < SIZE; x += 3)
      for (let y = 1; y < SIZE; y += 3) {
        const one = glNameAt(gl.map, [x, y]);
        const other = canvas.map.forEachFeatureAtPixel([x, y], (name) => name, {
          layerFilter: (layer) => layer.get("overlay") === PLACE_LABEL_OVERLAY,
        });
        if (other !== undefined) found += 1;
        expect(ids(one), `${x},${y}`).toEqual(ids(other));
      }
    expect(found).toBeGreaterThan(200);
  }
  const { gl, canvas } = pairs[1]!;
  const hovered = gl.layer.getSource()!.getFeatures()[2]!;
  setLayerHover(gl.layer, hovered);
  setLayerHover(canvas.layer, canvas.layer.getSource()!.getFeatures()[2]!);
  gl.names.restyle();
  canvas.names.restyle();
  await rest(gl.map);
  await rest(canvas.map);
  expect(differing(pixels(gl.map, gl.target), pixels(canvas.map, canvas.target))).toBeLessThan(
    SIZE * SIZE * 0.005,
  );
});

test("without the GL layer, or once its context is lost, the canvas draws the names", async () => {
  const pins = town(40);
  const search = location.search;
  history.replaceState(null, "", "?pins=canvas");
  const forced = mount(pins, true);
  history.replaceState(null, "", search === "" ? location.pathname : search);
  await rest(forced.map);
  expect(forced.map.get(GL_DRAWS_NAMES)).not.toBe(true);
  expect(canvasNames(forced.map).length).toBeGreaterThan(0);
  const gl = mount(pins, true);
  await rest(gl.map);
  const drawn = glNames(gl.map);
  const glCanvas = [...gl.target.querySelectorAll("canvas")].find(
    (element) => element.getContext("webgl2") !== null,
  )!;
  const extension = glCanvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
  extension.loseContext();
  await wait(50);
  gl.map.renderSync();
  expect(gl.map.get(GL_DRAWS_NAMES)).toBe(false);
  expect(canvasNames(gl.map)).toEqual(drawn);
  extension.restoreContext();
  await wait(50);
  await rest(gl.map);
  expect(gl.map.get(GL_DRAWS_NAMES)).toBe(true);
  expect(glNames(gl.map)).toEqual(drawn);
});

const placeNow = (map: OlMap) => {
  map.renderSync();
  glPinsLayer(map)!.names().flush();
  map.renderSync();
};

const board = feature("board", "NoticeBoard", 0, 0);

// Speculative zoom steps share the queue. Only the name placement asks for a timeout.
const watchNameSlices = () => {
  const idle = vi.spyOn(window, "requestIdleCallback").mockReturnValue(1);
  return () => {
    const timed = idle.mock.calls.filter(([, options]) => options?.timeout !== undefined);
    expect(timed).toHaveLength(1);
    const [slice, options] = timed[0]!;
    expect(options!.timeout).toBeGreaterThan(0);
    idle.mockClear();
    return slice;
  };
};

// Keep one placed signpost outside the view while the remaining labels wait for idle time.
const previous = feature("previous", "RoadSign", -480, -480);
const pending = (pins: ReadonlyArray<AtlasFeature>, resolution = 1) => {
  const all = [...pins, previous];
  const mounted = mount(all, true, resolution, 1, false);
  setLayerLabels(mounted.layer, labelsOf([previous]));
  mounted.map.renderSync();
  expect(glAll(mounted.map)).toEqual([previous.id]);
  setLayerLabels(mounted.layer, labelsOf(all));
  mounted.map.renderSync();
  expect(glPinsLayer(mounted.map)!.names().busy()).toBe(true);
  expect(glAll(mounted.map)).toEqual([previous.id]);
  return mounted;
};

test("a gesture pauses a fade and a quick return reverses it from the last drawn opacity", () => {
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const { map, target } = mount([board], true, 1);
  placeNow(map);
  const view = map.getView();
  const full = pixels(map, target);
  view.setResolution(2);
  placeNow(map);
  now += NAME_FADE_MS / 3;
  const part = pixels(map, target);
  expect(differing(part, full)).toBeGreaterThan(100);
  view.beginInteraction();
  const moving = pixels(map, target);
  now += NAME_FADE_MS * 2;
  const paused = pixels(map, target);
  view.setResolution(1);
  view.endInteraction();
  placeNow(map);
  expect(differing(pixels(map, target), part)).toBe(0);
  expect(differing(paused, moving)).toBe(0);
  now += NAME_FADE_MS;
  expect(differing(pixels(map, target), full)).toBe(0);
});

test("transparent arrivals take no clicks and switching to reduced motion finishes the fade", () => {
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now);
  const { map } = mount([board], true, 2);
  placeNow(map);
  map.getView().setResolution(1);
  placeNow(map);
  const names = glPinsLayer(map)!.names();
  const hit = () => {
    for (let y = 215; y < 300; y++)
      for (let x = 130; x < 270; x++) if (glNameAt(map, [x, y]) !== undefined) return true;
    return false;
  };
  expect(names.busy()).toBe(true);
  expect(hit()).toBe(false);
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  map.renderSync();
  expect(names.busy()).toBe(false);
  expect(hit()).toBe(true);
  map.getView().setResolution(2);
  placeNow(map);
  expect(names.busy()).toBe(false);
  expect(hit()).toBe(false);
});

test("the first placement draws the names with their pins though no idle time comes", async () => {
  vi.spyOn(window, "requestIdleCallback").mockReturnValue(1);
  const pins = town(40);
  const gl = mount(pins, true);
  const canvas = mount(pins, false);
  for (const { map } of [gl, canvas]) {
    await wait(GLIDE_MS + 30);
    map.renderSync();
  }
  expect(glNames(gl.map).length).toBeGreaterThan(0);
  expect(glNames(gl.map)).toEqual(canvasNames(canvas.map));
});

test("labels arriving after an empty frame and names shown again need no idle time", () => {
  vi.spyOn(window, "requestIdleCallback").mockReturnValue(1);
  const { map, layer, names } = mount([board], true, 1, 1, false);
  setLayerLabels(layer, new Map());
  map.renderSync();
  expect(glAll(map)).toEqual([]);
  setLayerLabels(layer, labelsOf([board]));
  map.renderSync();
  expect(glAll(map)).toEqual([board.id]);
  names.group.setVisible(false);
  map.renderSync();
  expect(glAll(map)).toEqual([]);
  setLayerLabels(layer, labelsOf([board], " translated"));
  names.group.setVisible(true);
  map.renderSync();
  expect(glAll(map)).toEqual([board.id]);
});

test("a costly first placement yields between batches and finishes without idle time", async () => {
  vi.spyOn(window, "requestIdleCallback").mockReturnValue(1);
  let time = 0;
  vi.spyOn(performance, "now").mockImplementation(() => (time += 10));
  // The larger region's feature count and extent in tools/fixtures/scale-profile.ts.
  const { map } = mount(town(833, 3000), true);
  const names = glPinsLayer(map)!.names();
  expect(names.busy()).toBe(true);
  for (let frame = 0; frame < 60 && names.busy(); frame++) await new Promise(requestAnimationFrame);
  expect(names.busy()).toBe(false);
  expect(glAll(map).length).toBeGreaterThan(0);
});

test("a later placement progresses when its idle callback times out", () => {
  const nextSlice = watchNameSlices();
  const { map } = pending([board]);
  nextSlice()({ timeRemaining: () => 0, didTimeout: true });
  map.renderSync();
  expect(glAll(map)).toEqual([board.id, previous.id]);
});

test("an interrupted idle placement restarts even when the camera returns to the same spot", () => {
  const nextSlice = watchNameSlices();
  const { map } = pending([board]);
  const view = map.getView();
  const slice = nextSlice();
  view.beginInteraction();
  map.renderSync();
  slice({ timeRemaining: () => 8, didTimeout: false });
  expect(glAll(map)).toEqual([previous.id]);
  expect(glPinsLayer(map)!.names().busy()).toBe(false);
  view.endInteraction();
  map.renderSync();
  nextSlice()({ timeRemaining: () => 8, didTimeout: false });
  map.renderSync();
  expect(glAll(map)).toEqual([board.id, previous.id]);
});

test("keyboard pans, zooms and search flights cannot publish a pending placement", () => {
  // A cancelled flight can advance past the label limit if the clock ticks during View.animate.
  vi.spyOn(Date, "now").mockReturnValue(Date.now());
  const { map, target, layer } = pending([board]);
  map.addInteraction(new KeyboardPan());
  map.addInteraction(new KeyboardZoom());
  const view = map.getView();
  const key = (key: string) =>
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  for (const start of [
    () => key("ArrowRight"),
    () => key("+"),
    () => moveAndZoomTo(view, [50, 50], 2),
  ]) {
    setLayerLabels(layer, labelsOf([board, previous]));
    map.renderSync();
    expect(glPinsLayer(map)!.names().busy()).toBe(true);
    start();
    expect(view.getAnimating()).toBe(true);
    placeNow(map);
    expect(glAll(map)).toEqual([previous.id]);
    view.cancelAnimations();
  }
  placeNow(map);
  expect(glAll(map)).toEqual([board.id, previous.id]);
});

test("found and floor filters hide and restore the only name without idle time", () => {
  vi.spyOn(window, "requestIdleCallback").mockReturnValue(1);
  const { map, layer } = mount([board], true, 1);
  expect(glAll(map)).toEqual([board.id]);
  const progress = setFound(EMPTY_PROGRESS, featureProgressKey(board.id), true);
  setLayerProgress(layer, progress, EMPTY_ALIASES, true);
  map.renderSync();
  expect(glAll(map)).toEqual([]);
  setLayerProgress(layer, progress, EMPTY_ALIASES, false);
  map.renderSync();
  expect(glAll(map)).toEqual([board.id]);
  const levelOf = () => ({
    plan: "house",
    building: true,
    unpictured: false,
    levelNumbers: [1, 2],
    level: 1,
    number: 2,
    place: "above" as const,
  });
  setLayerIndoor(layer, { levelOf, shown: new Map([["house", 0]]) });
  map.renderSync();
  expect(glAll(map)).toEqual([]);
  setLayerIndoor(layer, { levelOf, shown: new Map([["house", 1]]) });
  map.renderSync();
  expect(glAll(map)).toEqual([board.id]);
});

test("the player label moves a fast-travel name to the same side as on canvas and gives it back", () => {
  const pins = [feature("sign", "RoadSign", 0, 0)];
  const gl = mount(pins, true, 1, 2);
  const canvas = mount(pins, false, 1, 2);
  const players = [gl, canvas].map(({ map }) => {
    const player = createPlayerLayer();
    map.addLayer(player);
    return player;
  });
  const box = () => {
    placeNow(gl.map);
    canvas.map.renderSync();
    expect(differing(pixels(gl.map, gl.target), pixels(canvas.map, canvas.target))).toBeLessThan(
      100,
    );
    return glPinsLayer(gl.map)!.names().boxes()[0]!.box;
  };
  const initial = box();
  expect(initial[1]).toBeGreaterThan(200);
  for (const player of players) setPlayer(player, { x: 0, y: 0, yaw: 0 }, undefined, "Player");
  expect(box()).not.toEqual(initial);
  for (const player of players) setPlayer(player, undefined, undefined, "");
  expect(box()).toEqual(initial);
});

test("a highlight pin covers the fast-travel name beneath it", () => {
  const { map, target, names } = mount([feature("sign", "RoadSign", 0, 0)], true, 1);
  placeNow(map);
  const [left = 0, top = 0, right = 0, bottom = 0] = glPinsLayer(map)!.names().boxes()[0]!.box;
  const pin = feature("high", "NoticeBoard", (left + right) / 2 - 200, 200 - (top + bottom) / 2);
  const highlight = createFeatureLayer([pin], DEFAULT, ART);
  highlight.setZIndex(HIGHLIGHT_PIN_LAYER_Z);
  map.addLayer(highlight);
  const restore = dimOtherPins(map, highlight);
  placeNow(map);
  const drawn = pixels(map, target);
  names.group.setVisible(false);
  const alone = pixels(map, target);
  let covered = 0;
  for (let y = Math.ceil(top); y < bottom; y++)
    for (let x = Math.ceil(left); x < right; x++) {
      const i = (y * SIZE + x) * 4;
      if (alone[i + 3] !== 255) continue;
      covered++;
      expect(drawn.slice(i, i + 4)).toEqual(alone.slice(i, i + 4));
    }
  expect(covered).toBeGreaterThan(20);
  restore();
});

test("a language switch between idle slices discards the old plan", () => {
  const nextSlice = watchNameSlices();
  const pins = town(100);
  const { map, layer, target } = pending(pins, 0.5);
  nextSlice()({ timeRemaining: () => 0, didTimeout: false });
  const resume = nextSlice();
  const labels = labelsOf(pins, " (new)");
  setLayerLabels(layer, labels);
  resume({ timeRemaining: () => 8, didTimeout: false });
  expect(glAll(map)).toEqual([previous.id]);
  expect(glPinsLayer(map)!.names().busy()).toBe(false);
  placeNow(map);
  const canvas = mount(pins, false);
  setLayerLabels(canvas.layer, labels);
  canvas.map.renderSync();
  expect(glNames(map)).toEqual(canvasNames(canvas.map));
  expect(differing(pixels(map, target), pixels(canvas.map, canvas.target))).toBeLessThan(800);
});

test("a font loaded after the first placement refreshes the label raster until detach", async () => {
  const { map, layer } = mount([board], true, 1);
  const refresh = vi.fn(() => refreshLayerTokens(layer));
  const stop = refreshWhenMapTokensReady(refresh);
  await document.fonts.ready;
  placeNow(map);
  const initial = glPinsLayer(map)!.names().boxes();
  refresh.mockClear();
  document.documentElement.style.setProperty("--w3-map-label-scale", "0.8");
  document.fonts.dispatchEvent(new Event("loadingdone"));
  placeNow(map);
  expect(glPinsLayer(map)!.names().boxes()).not.toEqual(initial);
  stop();
  document.fonts.dispatchEvent(new Event("loadingdone"));
  expect(refresh).toHaveBeenCalledTimes(1);
});

test("a high-density label uses the canvas hit mask at CSS pixel size", () => {
  vi.spyOn(window, "devicePixelRatio", "get").mockReturnValue(3);
  const gl = mount([board], true, 1, 3);
  const canvas = mount([board], false, 1, 3);
  placeNow(gl.map);
  canvas.map.renderSync();
  let hits = 0;
  for (let x = 145; x < 255; x++)
    for (let y = 215; y < 280; y++) {
      const pixel = [x, y];
      const hit = canvas.map.forEachFeatureAtPixel(pixel, () => true, {
        layerFilter: (layer) => layer.get("overlay") === PLACE_LABEL_OVERLAY,
      });
      if (hit) hits++;
      expect(glNameAt(gl.map, pixel) !== undefined, `${x}, ${y}`).toBe(hit === true);
    }
  expect(hits).toBeGreaterThan(100);
});

test("an oversized name gives drawing back to canvas after a single repack", () => {
  const far = feature("far", "NoticeBoard", 350, 0);
  const { map, layer } = mount([far], true, 1);
  setLayerLabels(layer, new Map([[far.id, "W".repeat(250)]]));
  const names = glPinsLayer(map)!;
  for (let i = 0; i < 4; i++) placeNow(map);
  expect(names.stats().resets).toBe(1);
  expect(map.get(GL_DRAWS_NAMES)).toBe(false);
});

test("ordinary names yield to the player label's full OpenLayers obstacle", () => {
  const gl = mount([board], true, 1, 2);
  const canvas = mount([board], false, 1, 2);
  for (const { map } of [gl, canvas]) {
    const player = createPlayerLayer();
    map.addLayer(player);
    setPlayer(player, { x: 100, y: -25, yaw: 0 }, undefined, "Player");
    const marker = player.getSource()!.getFeatures()[0]!;
    const style = marker.getStyle();
    if (!style || typeof style === "function" || Array.isArray(style))
      throw new Error("missing marker");
    style.getText()!.setPadding([20, 0, 0, 150]);
    marker.changed();
  }
  placeNow(gl.map);
  expect(canvasNames(canvas.map)).toEqual([]);
  expect(glAll(gl.map)).toEqual([]);
});

test.each([true, false])(
  "a preselected name draws on the first frame and returns with its translation (GL %s)",
  (gl) => {
    const pin = feature("selected", "RoadSign", 0, 0);
    const { map, layer, names } = mount([pin], gl, 1, 1, false);
    const lit = names.group.getLayers().item(2)!;
    setLayerSelection(layer, pin.id);
    expect(canvasNames(map)).toEqual([pin.id]);
    setLayerLabels(layer, new Map());
    expect(lit.getVisible()).toBe(false);
    expect(canvasNames(map)).toEqual([]);
    setLayerLabels(layer, labelsOf([pin], " translated"));
    expect(canvasNames(map)).toEqual([pin.id]);
    names.group.setVisible(false);
    expect(canvasNames(map)).toEqual([]);
    names.group.setVisible(true);
    expect(canvasNames(map)).toEqual([pin.id]);
    setLayerSelection(layer, undefined);
    expect(lit.getVisible()).toBe(false);
  },
);

test("a selected name keeps its canvas side without replanning during a zoom", () => {
  const pin = feature("selected", "RoadSign", 0, 0);
  const { map, layer } = mount([pin], true, 1);
  setLayerSelection(layer, pin.id);
  placeNow(map);
  expect(canvasNames(map)).toEqual([pin.id]);
  const scan = vi.spyOn(PinStyles.prototype, "placeLabel");
  const view = map.getView();
  view.beginInteraction();
  view.setResolution(2);
  map.renderSync();
  view.setResolution(3);
  map.renderSync();
  expect(canvasNames(map)).toEqual([pin.id]);
  expect(scan).not.toHaveBeenCalled();
  view.endInteraction();
});

test("the opt-in probes and GL textures are released on detach", () => {
  const keys = ["__atlasNamesProbe", "__atlasPinsProbe", "__atlasGlStats"];
  for (const key of keys) {
    expect(Reflect.has(window, key)).toBe(false);
    Reflect.set(window, key, undefined);
  }
  const { map, target } = mount([board], true, 1);
  placeNow(map);
  for (const key of keys) expect(typeof Reflect.get(window, key)).toBe("function");
  const gl = [...target.querySelectorAll("canvas")]
    .map((c) => c.getContext("webgl2"))
    .find((context) => context !== null)!;
  const release = vi.spyOn(gl, "deleteTexture");
  const layer = glPinsLayer(map)!;
  const pages = layer.stats().pages;
  expect(pages).toBeGreaterThan(0);
  const entry = mounted.at(-1)!;
  entry.detach();
  entry.detach = () => {};
  expect(release.mock.calls.length).toBeGreaterThanOrEqual(pages + 2);
  expect(layer.stats().bytes).toBe(0);
  for (const key of keys) expect(Reflect.has(window, key)).toBe(false);
});
