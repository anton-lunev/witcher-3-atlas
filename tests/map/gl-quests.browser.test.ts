import { Schema } from "effect";
import i18next from "i18next";
import { easeOut } from "ol/easing";
import type BaseLayer from "ol/layer/Base";
import type VectorLayer from "ol/layer/Vector";
import OlMap from "ol/Map";
import { Projection } from "ol/proj";
import type VectorSource from "ol/source/Vector";
import View from "ol/View";
import { afterEach, expect, test, vi } from "vitest";
import { ObjectiveId, QuestId, WorldPosition } from "../../src/data/schema.ts";
import {
  createFeatureLayer,
  pinGroupRevision,
  setLayerSplitResolution,
  splitResolution,
} from "../../src/map/features.ts";
import { attachGlPins, glQuestLayer } from "../../src/map/gl/attach.ts";
import { NAME_FADE_MS } from "../../src/map/gl/names.ts";
import { QUEST_FADE_MS } from "../../src/map/gl/quests.ts";
import { HIGHLIGHT_LABEL_LAYER_Z } from "../../src/map/layer-order.ts";
import { GLIDE_MS } from "../../src/map/pin-motion.ts";
import type { PinArtSet } from "../../src/map/pin-art.ts";
import { startAt, startsInExtent, stepPin } from "../../src/map/selection.ts";
import { GL_DRAWS_PINS, GL_DRAWS_QUESTS } from "../../src/map/zoom-frozen-layer.ts";
import type { Marker } from "../../src/quests/model.ts";
import {
  createObjectiveLayer,
  nudgeStart,
  setObjectiveMarkers,
  setStartFocus,
} from "../../src/quests/objective-layer.ts";
import { createPlayerLayer, setPlayer } from "../../src/saves/player-layer.ts";
import type { Filters } from "../../src/state/preferences.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";

const SIZE = 300;
const FINEST = 0.25;
const COARSEST = 8;
const DEFAULT: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] };

const quest = (at: number) =>
  Schema.decodeSync(QuestId)(`A0000000-00000000-00000000-${String(at).padStart(8, "0")}`);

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

// Starts of every kind and type, objectives, dashed conditional circles and level badges over the
// view, from a fixed seed.
const markers = (count: number, reach = 120): Array<Marker> => {
  let seed = 11;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const types = ["main", "secondary", "contract", "treasure-hunt"] as const;
  return Array.from({ length: count }, (_, at) => {
    const kind = (["point", "area", "mobile"] as const)[at % 3]!;
    const start = at % 4 !== 3;
    return {
      quest: quest(at),
      source: start ? "start" : Schema.decodeSync(ObjectiveId)(`o${at}`),
      kind,
      position: Schema.decodeSync(WorldPosition)({
        x: Math.round((next() * 2 - 1) * reach),
        y: Math.round((next() * 2 - 1) * reach),
        z: 0,
      }),
      radius: kind === "area" ? 12 : 0,
      conditional: at % 5 === 0,
      floorId: undefined,
      featureId: undefined,
      ...(start ? { pin: "QuestAvailable" as const, questType: types[at % 4] } : {}),
      ...(at % 7 === 0 ? { level: { number: 1, direction: "up" as const } } : {}),
      found: at % 6 === 0,
    };
  });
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
  return { map, target };
};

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

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const settle = () => wait(50);
// Within a few edge pixels: the GL layer samples the same rasters and draws the circles itself.
const CLOSE = SIZE * SIZE * 0.005;
// Until the pins' glide has landed and the counts it brought have faded in (docs/ui.md 7.2).
const LANDED_MS = GLIDE_MS + NAME_FADE_MS + 100;

let art: PinArtSet | undefined;
const questArt = async () => {
  art ??= await pinArtSet(["QuestAvailable", "NoticeBoard", "Whetstone"], [360, 360]);
  return art;
};

// The same marks, over the same pins, on a GL map and on a Canvas2D one.
const pair = async (
  marks: ReadonlyArray<Marker>,
  options: { resolution?: number; pixelRatio?: number; pins?: boolean } = {},
) => {
  const set = await questArt();
  const make = () => {
    const layers: Array<BaseLayer> = [];
    if (options.pins === true) {
      const pins = marks
        .slice(0, 12)
        .flatMap((mark, at) => [
          feature(`n${at}`, "NoticeBoard", mark.position.x, mark.position.y),
          feature(`w${at}`, "Whetstone", mark.position.x + 1, mark.position.y),
        ]);
      const layer = createFeatureLayer(pins, DEFAULT, set);
      setLayerSplitResolution(layer, splitResolution(FINEST));
      layers.push(layer);
    }
    const objectives = createObjectiveLayer(marks, set);
    layers.push(objectives);
    return { layers, objectives };
  };
  const glSide = make();
  const canvasSide = make();
  const gl = mount(glSide.layers, true, options.resolution, options.pixelRatio);
  const canvas = mount(canvasSide.layers, false, options.resolution, options.pixelRatio);
  await settle();
  return {
    gl: { ...gl, layer: glSide.objectives },
    canvas: { ...canvas, layer: canvasSide.objectives },
  };
};

const same = (
  gl: { map: OlMap; target: HTMLElement },
  canvas: { map: OlMap; target: HTMLElement },
) => differing(pixels(gl.map, gl.target), pixels(canvas.map, canvas.target));

test("the GL layer draws the quest marks the Canvas2D path draws, at both pixel ratios", async () => {
  for (const pixelRatio of [1, 2]) {
    const { gl, canvas } = await pair(markers(60), { pixelRatio });
    expect(gl.map.get(GL_DRAWS_QUESTS)).toBe(true);
    expect(glQuestLayer(gl.map)).toBeDefined();
    expect(glQuestLayer(canvas.map)).toBeUndefined();
    const reference = pixels(canvas.map, canvas.target);
    expect(inked(reference)).toBeGreaterThan(2000);
    expect(differing(pixels(gl.map, gl.target), reference), `ratio ${pixelRatio}`).toBeLessThan(
      CLOSE,
    );
  }
});

test("starts moved aside of the pin groups under them draw and answer where the canvas has them", async () => {
  const marks = markers(30, 90);
  const { gl, canvas } = await pair(marks, { pins: true, resolution: 2 });
  expect(same(gl, canvas)).toBeLessThan(CLOSE);
  const id = (hit: ReturnType<typeof startAt>) =>
    hit === undefined ? undefined : `${hit.start.get("quest")}|${hit.start.get("kind")}`;
  let hits = 0;
  for (let x = 3; x < SIZE; x += 6)
    for (let y = 3; y < SIZE; y += 6) {
      const one = id(startAt(gl.map, [x, y]));
      expect(one, `${x},${y}`).toBe(id(startAt(canvas.map, [x, y])));
      if (one !== undefined) hits += 1;
    }
  expect(hits).toBeGreaterThan(20);
});

test("a chosen quest, a hovered start, a focused objective and found progress redraw as on the canvas", async () => {
  const marks = markers(40);
  const { gl, canvas } = await pair(marks);
  const before = pixels(gl.map, gl.target);
  const chosen = marks[1]!.quest;
  setStartFocus(gl.layer, { chosen });
  setStartFocus(canvas.layer, { chosen });
  const tracked = pixels(gl.map, gl.target);
  expect(differing(tracked, before)).toBeGreaterThan(50);
  expect(same(gl, canvas)).toBeLessThan(CLOSE);
  const hovered = (layer: VectorLayer<VectorSource>) =>
    layer
      .getSource()!
      .getFeatures()
      .find((each) => each.get("quest") === marks[2]!.quest);
  setStartFocus(gl.layer, { hovered: hovered(gl.layer), objectives: ["o3"] });
  setStartFocus(canvas.layer, { hovered: hovered(canvas.layer), objectives: ["o3"] });
  expect(same(gl, canvas)).toBeLessThan(CLOSE);
  // A save marks every start found: the pins fade at once, with no fade of their own.
  const found = marks.map((mark) => ({ ...mark, found: true }));
  setObjectiveMarkers(gl.layer, found);
  setObjectiveMarkers(canvas.layer, found);
  expect(same(gl, canvas)).toBeLessThan(CLOSE);
  expect(glQuestLayer(gl.map)!.fades()).toEqual([]);
});

test("the item view dims the quest marks to the canvas's opacity", async () => {
  const { gl, canvas } = await pair(markers(40));
  const bright = pixels(gl.map, gl.target);
  gl.layer.setOpacity(0.3);
  canvas.layer.setOpacity(0.3);
  expect(differing(pixels(gl.map, gl.target), bright)).toBeGreaterThan(1000);
  expect(same(gl, canvas)).toBeLessThan(CLOSE);
});

test("type marks crossing their zoom limit fade in, and fade out only at rest", async () => {
  const marks = markers(20).filter((mark) => mark.source === "start");
  const { gl, canvas } = await pair(marks, { resolution: COARSEST });
  const layer = glQuestLayer(gl.map)!;
  const typeMarks = () => layer.shown().filter((id) => id.endsWith("|mark"));
  expect(typeMarks()).toEqual([]);
  gl.map.getView().setResolution(COARSEST / 2);
  gl.map.renderSync();
  const coming = layer.fades();
  expect(coming.length).toBeGreaterThan(0);
  expect(coming.every(({ direction }) => direction === "in")).toBe(true);
  expect(coming.flatMap(({ ids }) => ids).every((id) => id.endsWith("|mark"))).toBe(true);
  expect(typeMarks().length).toBe(coming.flatMap(({ ids }) => ids).length);
  await wait(QUEST_FADE_MS / 2);
  gl.map.renderSync();
  const halfway = layer.fades()[0]!.alpha;
  expect(halfway).toBeGreaterThan(0);
  expect(halfway).toBeLessThan(1);
  await wait(QUEST_FADE_MS + 50);
  gl.map.renderSync();
  expect(layer.fades()).toEqual([]);
  canvas.map.getView().setResolution(COARSEST / 2);
  expect(same(gl, canvas)).toBeLessThan(CLOSE);
  // Zooming out past the limit in a gesture keeps the leaving marks still until the view rests.
  const view = gl.map.getView();
  view.setHint(1, 1);
  view.setResolution(COARSEST);
  gl.map.renderSync();
  const going = layer.fades();
  expect(going.length).toBeGreaterThan(0);
  expect(going.every(({ direction, alpha }) => direction === "out" && alpha === 1)).toBe(true);
  await wait(QUEST_FADE_MS + 50);
  gl.map.renderSync();
  expect(layer.fades()[0]!.alpha).toBe(1);
  view.setHint(1, -1);
  gl.map.renderSync();
  await wait(QUEST_FADE_MS + 50);
  gl.map.renderSync();
  expect(layer.fades()).toEqual([]);
  expect(typeMarks()).toEqual([]);
});

test("marks a level change brings fade in; marks it takes fade out", async () => {
  const marks = markers(20);
  const { gl, canvas } = await pair(marks);
  const layer = glQuestLayer(gl.map)!;
  const badged = marks.map((mark) => ({
    ...mark,
    level: { number: 2, direction: "down" as const },
  }));
  setObjectiveMarkers(gl.layer, badged);
  setObjectiveMarkers(canvas.layer, badged);
  gl.map.renderSync();
  const fades = layer.fades();
  expect(fades.some(({ direction }) => direction === "in")).toBe(true);
  expect(fades.flatMap(({ ids }) => ids).filter((id) => !id.endsWith("|badge"))).toEqual([]);
  await wait(QUEST_FADE_MS + 50);
  expect(same(gl, canvas)).toBeLessThan(CLOSE);
  const fewer = badged.slice(0, 5);
  setObjectiveMarkers(gl.layer, fewer);
  setObjectiveMarkers(canvas.layer, fewer);
  gl.map.renderSync();
  expect(layer.fades().every(({ direction }) => direction === "out")).toBe(true);
  expect(layer.fades().length).toBeGreaterThan(0);
  await wait(QUEST_FADE_MS + 50);
  expect(same(gl, canvas)).toBeLessThan(CLOSE);
  expect(layer.fades()).toEqual([]);
});

test("a fade under way goes on through the next level change", async () => {
  const marks = markers(12);
  const { gl } = await pair(marks.slice(0, 6));
  const layer = glQuestLayer(gl.map)!;
  const coming = (prefix: string) =>
    layer
      .fades()
      .filter(
        ({ direction, ids }) => direction === "in" && ids.some((id) => id.startsWith(prefix)),
      );
  const second = { ...marks[6]!, level: { number: 1, direction: "up" as const } };
  const third = marks[7]!;
  setObjectiveMarkers(gl.layer, [...marks.slice(0, 6), second]);
  gl.map.renderSync();
  await wait(QUEST_FADE_MS / 2);
  gl.map.renderSync();
  const [midway] = coming(second.quest);
  expect(midway?.alpha).toBeGreaterThan(0);
  expect(midway?.alpha).toBeLessThan(1);
  // The next change keeps the fading mark, its badge now naming another level, and brings another.
  setObjectiveMarkers(gl.layer, [
    ...marks.slice(0, 6),
    { ...second, level: { number: 2, direction: "up" as const } },
    third,
  ]);
  gl.map.renderSync();
  expect(coming(second.quest)[0]?.alpha).toBeGreaterThanOrEqual(midway!.alpha);
  expect(coming(third.quest)[0]?.alpha).toBeLessThan(midway!.alpha);
  await wait(QUEST_FADE_MS / 2 + 30);
  gl.map.renderSync();
  expect(coming(second.quest)).toEqual([]);
  expect(coming(third.quest).length).toBeGreaterThan(0);
});

test("steps ahead are built at rest, and a wheel zoom draws them with no build in its frames", async () => {
  const { gl, canvas } = await pair(markers(40), { pins: true, resolution: 1 });
  const layer = glQuestLayer(gl.map)!;
  layer.flushAhead();
  const { live, ahead } = layer.stats();
  expect(ahead).toBeGreaterThan(0);
  const view = gl.map.getView();
  const during: Array<number> = [];
  const listener = () => {
    if (view.getAnimating()) during.push(layer.stats().live);
  };
  gl.map.on("postrender", listener);
  const target = 2 ** 0.5;
  await new Promise((resolve) => view.animate({ resolution: target, duration: 200 }, resolve));
  gl.map.un("postrender", listener);
  expect(during.length).toBeGreaterThan(2);
  expect(during.every((count) => count === live)).toBe(true);
  canvas.map.getView().setResolution(target);
  await wait(LANDED_MS);
  expect(same(gl, canvas)).toBeLessThan(CLOSE);
});

test("a lost WebGL context hands the marks to the canvas and a restored one takes them back", async () => {
  const { gl, canvas } = await pair(markers(40));
  const layer = glQuestLayer(gl.map)!;
  // No pin layer here, so the only WebGL canvas is the quest layer's.
  const questCanvas = [...gl.target.querySelectorAll("canvas")].find(
    (each) => each.getContext("webgl2") !== null,
  )!;
  const lose = questCanvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
  lose.loseContext();
  await expect.poll(() => gl.map.get(GL_DRAWS_QUESTS)).toBe(false);
  const reference = pixels(canvas.map, canvas.target);
  expect(differing(pixels(gl.map, gl.target), reference)).toBeLessThan(CLOSE);
  const restored = new Promise((resolve) =>
    questCanvas.addEventListener("webglcontextrestored", resolve, { once: true }),
  );
  lose.restoreContext();
  await restored;
  expect(gl.map.get(GL_DRAWS_QUESTS)).toBe(true);
  await settle();
  expect(differing(pixels(gl.map, gl.target), reference)).toBeLessThan(CLOSE);
  expect(layer.stats().bytes).toBeGreaterThan(0);
});

test("?pins=canvas or a browser without WebGL2 keeps the quest marks on the canvas", async () => {
  const set = await questArt();
  const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")!;
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    ...original,
    value(this: HTMLCanvasElement, kind: string, ...rest: Array<unknown>) {
      return kind === "webgl2" ? null : Reflect.apply(original.value, this, [kind, ...rest]);
    },
  });
  try {
    const { map, target } = mount([createObjectiveLayer(markers(20), set)], true);
    expect(glQuestLayer(map)).toBeUndefined();
    expect(map.get(GL_DRAWS_QUESTS)).not.toBe(true);
    expect(inked(pixels(map, target))).toBeGreaterThan(0);
  } finally {
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", original);
  }
  history.replaceState(null, "", `${location.pathname}?pins=canvas`);
  try {
    const { map } = mount([createObjectiveLayer(markers(20), set)], true);
    expect(glQuestLayer(map)).toBeUndefined();
  } finally {
    history.replaceState(null, "", location.pathname);
  }
});

test("a start moved aside at another nudge step glides there, and lands where the canvas draws it", async () => {
  const marks = markers(30, 90);
  const { gl, canvas } = await pair(marks, { pins: true, resolution: 2 });
  const layer = glQuestLayer(gl.map)!;
  // Step out a quarter octave at a time until a start is moved aside differently.
  let resolution = 2;
  let glides = layer.glides();
  for (let step = 0; step < 12 && glides.length === 0; step++) {
    resolution *= 2 ** 0.25;
    gl.map.getView().setResolution(resolution);
    gl.map.renderSync();
    glides = layer.glides();
  }
  expect(glides.length).toBe(1);
  const ids = glides[0]!.ids;
  expect(ids.every((id) => /\|start\|/.test(id))).toBe(true);
  // Nothing about it fades: the start keeps showing on its way.
  const fading = new Set(layer.fades().flatMap((fade) => fade.ids));
  expect(ids.filter((id) => fading.has(id))).toEqual([]);
  await wait(GLIDE_MS / 2);
  gl.map.renderSync();
  const halfway = layer.glides()[0]?.t ?? 1;
  expect(halfway).toBeGreaterThan(0);
  expect(halfway).toBeLessThan(1);
  canvas.map.getView().setResolution(resolution);
  await wait(Math.max(QUEST_FADE_MS, GLIDE_MS) + 100);
  gl.map.renderSync();
  expect(layer.glides()).toEqual([]);
  expect(same(gl, canvas)).toBeLessThan(CLOSE);
});

test("canvas hits and N follow the painted frame through an interrupted glide and reduced motion", async () => {
  const tick = clock();
  const {
    canvas: { map, layer },
  } = await pair(markers(1, 0), { pins: true, resolution: 2 });
  const [start] = layer.getSource()!.getFeatures();
  const from = nudgeStart(layer, start!, 2)![0]!;
  const check = (x: number) => {
    const pixel = map.getPixelFromCoordinate([x, 0]);
    expect(
      map.forEachFeatureAtPixel(pixel, (feature) => feature, {
        hitTolerance: 4,
        layerFilter: (candidate) => candidate === layer,
      }),
    ).toBe(start);
    const hit = startAt(map, pixel);
    expect(hit?.start).toBe(start);
    expect(hit?.centre[0]).toBeCloseTo(x);
    expect(startsInExtent(map, [x - 1, -1, x + 1, 1])[0]?.position.x).toBeCloseTo(x);
    expect(stepPin(map, [], undefined, undefined, 1)?.stop.position.x).toBeCloseTo(x);
  };
  const zoom = (resolution: number) => {
    map.getView().setResolution(resolution);
    map.renderSync();
  };
  zoom(1);
  const to = nudgeStart(layer, start!, 1)?.[0] ?? 0;
  expect(to).not.toBe(from);
  tick(GLIDE_MS / 4);
  check(from);
  map.renderSync();
  const halfway = from + (to - from) * easeOut(0.25);
  check(halfway);
  tick(GLIDE_MS / 4);
  zoom(1.25);
  check(halfway);
  tick(GLIDE_MS + 1);
  check(halfway);
  map.renderSync();
  check(nudgeStart(layer, start!, 1.25)![0]!);
  zoom(1);
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  map.renderSync();
  check(to);
  zoom(2);
  check(from);
});

test("a large zoom keeps a gliding canvas start clickable beyond the source search radius", async () => {
  const {
    canvas: { map, layer },
  } = await pair(markers(1, 0), { pins: true, resolution: 2 });
  const [start] = layer.getSource()!.getFeatures();
  const from = nudgeStart(layer, start!, 2)!;
  const view = map.getView();
  view.setCenter([-58, 0]);
  view.setResolution(0.3);
  map.renderSync();
  const pixel = map.getPixelFromCoordinate(from);
  expect(pixel[0]).toBeGreaterThan(0);
  expect(startAt(map, pixel)?.start).toBe(start);
  expect(stepPin(map, [], undefined, undefined, 1)?.stop.position.x).toBe(from[0]);
});

test("a canvas start returning after an empty build appears at its new spot", async () => {
  const {
    canvas: { map, layer },
  } = await pair(markers(1, 0), { pins: true, resolution: 1 });
  const [start] = layer.getSource()!.getFeatures();
  const view = map.getView();
  view.setCenter([350, 0]);
  map.renderSync();
  view.setCenter([0, 0]);
  view.setResolution(2);
  map.renderSync();
  const to = nudgeStart(layer, start!, 2)!;
  expect(startAt(map, map.getPixelFromCoordinate(to))?.centre).toEqual(to);
});

test("a pinch draws the steps built ahead while the pins regroup, as OpenLayers keeps its replay", async () => {
  const { gl, canvas } = await pair(markers(40), { pins: true, resolution: 2 });
  const layer = glQuestLayer(gl.map)!;
  layer.flushAhead();
  const view = gl.map.getView();
  const groups = () => pinGroupRevision(gl.map.getAllLayers());
  const before = groups();
  const { live } = layer.stats();
  view.setHint(1, 1);
  const factors = [1, 2, 3, 4, 5].map((eighth) => 2 ** (eighth / 8));
  for (const factor of factors) {
    view.setResolution(2 * factor);
    gl.map.renderSync();
  }
  expect(groups()).not.toBe(before);
  expect(layer.stats().live).toBe(live);
  view.setHint(1, -1);
  canvas.map.getView().setResolution(2 * factors.at(-1)!);
  await wait(LANDED_MS);
  expect(same(gl, canvas)).toBeLessThan(CLOSE);
});

const clock = () => {
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  return (ms: number) => {
    now += ms;
  };
};

test("hit tests and N follow the drawn start through a fade, including a reversal", async () => {
  const tick = clock();
  const [mark] = markers(1, 0);
  const layer = createObjectiveLayer([], await questArt());
  const { map, target } = mount([layer], true);
  const check = (visible: boolean) => {
    expect(inked(pixels(map, target)) > 0).toBe(visible);
    expect(startAt(map, [150, 150])?.start.get("quest")).toBe(visible ? mark!.quest : undefined);
    expect(startsInExtent(map, [-10, -10, 10, 10])).toHaveLength(visible ? 1 : 0);
  };
  setObjectiveMarkers(layer, [mark!]);
  check(false);
  tick(75);
  check(true);
  setObjectiveMarkers(layer, []);
  check(true);
  tick(30);
  check(true);
  setObjectiveMarkers(layer, [mark!]);
  check(true);
  expect(glQuestLayer(map)!.fades()[0]?.alpha).toBeCloseTo(0.3);
  tick(150);
  check(true);
  setObjectiveMarkers(layer, []);
  check(true);
  tick(151);
  check(false);
});

// docs/ui.md 7.2: a landing's frame regroups the pins after OpenLayers read its clock, so the glide
// it starts would be over by the next frame; it holds its start until then.
test("a glide shown in a slow frame starts from its first spot on the next frame", async () => {
  const tick = clock();
  const { gl } = await pair(markers(30, 90), { pins: true, resolution: 2 });
  const layer = glQuestLayer(gl.map)!;
  const slow = () => tick(100);
  gl.map.on("precompose", slow);
  let resolution = 2;
  for (let step = 0; step < 12 && layer.glides().length === 0; step++) {
    resolution *= 2 ** 0.25;
    gl.map.getView().setResolution(resolution);
    gl.map.renderSync();
  }
  gl.map.un("precompose", slow);
  expect(layer.glides()[0]?.t).toBe(0);
  tick(16);
  gl.map.renderSync();
  expect(layer.glides()[0]?.t).toBe(0);
  tick(GLIDE_MS / 4);
  gl.map.renderSync();
  expect(layer.glides()[0]?.t).toBeGreaterThan(0);
  expect(layer.glides()[0]?.t).toBeLessThan(1);
});

test("hit tests and N follow a glide, including a start removed on the way", async () => {
  const tick = clock();
  const {
    gl: { map, layer },
  } = await pair(markers(1, 0), { pins: true, resolution: 2 });
  const [start] = layer.getSource()!.getFeatures();
  const [from] = nudgeStart(layer, start!, 2)!;
  map.getView().setResolution(0.5);
  map.renderSync();
  tick(24);
  map.renderSync();
  const t = glQuestLayer(map)!.glides()[0]!.t;
  const [to = 0] = nudgeStart(layer, start!, 0.5) ?? [];
  const x = from! * (1 - t) + to * t;
  const at = (x: number) => startAt(map, map.getPixelFromCoordinate([x, 0]))?.start;
  expect(at(x)).toBe(start);
  expect(at(to)).toBeUndefined();
  expect(startsInExtent(map, [x - 1, -1, x + 1, 1])[0]?.position.x).toBeCloseTo(x);
  setObjectiveMarkers(layer, []);
  map.renderSync();
  expect(at(x)).toBe(start);
  expect(at(to)).toBeUndefined();
});

test("a gesture keeps the current look and fade clock through same-step rebuilds", async () => {
  const tick = clock();
  const marks = markers(2, 0);
  const layer = createObjectiveLayer([], await questArt());
  const { map } = mount([layer], true);
  const scene = glQuestLayer(map)!;
  map.getView().beginInteraction();
  setObjectiveMarkers(layer, marks);
  map.renderSync();
  expect(scene.shown().length).toBeGreaterThan(0);
  for (let step = 1; step <= 3; step++) {
    tick(50);
    setStartFocus(layer, { chosen: marks[step % 2]!.quest });
    map.renderSync();
    expect(scene.shown()).toContainEqual(
      expect.stringMatching(new RegExp("^" + marks[step % 2]!.quest + ".*glow$")),
    );
    expect(scene.fades()[0]?.alpha ?? 1).toBeCloseTo(step / 3);
  }
  setObjectiveMarkers(layer, []);
  map.renderSync();
  expect(scene.shown()).toEqual([]);
  let animate: boolean | undefined;
  map.once("postrender", ({ frameState }) => {
    animate = frameState?.animate;
  });
  map.renderSync();
  expect(animate).toBe(false);
  expect(scene.fades().length).toBeGreaterThan(0);
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  map.renderSync();
  expect(scene.fades()).toEqual([]);
});

test("consecutive slow rebuilds hold a new fade and glide for just one frame", async () => {
  const tick = clock();
  const { gl } = await pair(markers(2, 0), { pins: true, resolution: 2 });
  const scene = glQuestLayer(gl.map)!;
  const one = markers(1, 0);
  gl.map.getView().setResolution(0.5);
  setObjectiveMarkers(gl.layer, one);
  gl.map.on("precompose", () => tick(30));
  for (let frame = 0; frame < 3; frame++) {
    setStartFocus(gl.layer, { chosen: frame % 2 ? one[0]!.quest : undefined });
    gl.map.renderSync();
    if (frame < 2) {
      expect(scene.glides()[0]?.t).toBe(0);
      expect(scene.fades()[0]?.alpha).toBe(1);
    }
  }
  expect(scene.fades()[0]?.alpha).toBeCloseTo(1 - 30 / QUEST_FADE_MS);
  expect(scene.glides()[0]?.t).toBeGreaterThan(0);
});

test("reduced motion ends an active glide and fade without another build", async () => {
  const tick = clock();
  const { gl } = await pair(markers(2, 0), { pins: true, resolution: 2 });
  const scene = glQuestLayer(gl.map)!;
  gl.map.getView().setResolution(0.5);
  setObjectiveMarkers(gl.layer, markers(1, 0));
  gl.map.renderSync();
  tick(20);
  gl.map.renderSync();
  expect(scene.glides()).toHaveLength(1);
  expect(scene.fades()).toHaveLength(1);
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  gl.map.renderSync();
  expect(scene.glides()).toEqual([]);
  expect(scene.fades()).toEqual([]);
});

test("removing the layer before the idle build paints frees both builds", async () => {
  vi.spyOn(window, "requestIdleCallback").mockReturnValue(1);
  const layer = createObjectiveLayer(markers(4), await questArt());
  const { map } = mount([layer], true);
  const scene = glQuestLayer(map)!;
  scene.flushAhead();
  expect(scene.stats().bytes).toBeGreaterThan(0);
  map.removeLayer(layer);
  map.renderSync();
  expect(scene.stats().bytes).toBe(0);
});

test("the pin and quest canvases lose and recover their contexts independently", async () => {
  const { gl } = await pair(markers(4), { pins: true });
  const canvases = [...gl.target.querySelectorAll("canvas")].filter(
    (each) => each.getContext("webgl2") !== null,
  );
  expect(canvases).toHaveLength(2);
  for (const [index, own, other] of [
    [1, GL_DRAWS_QUESTS, GL_DRAWS_PINS],
    [0, GL_DRAWS_PINS, GL_DRAWS_QUESTS],
  ] as const) {
    const canvas = canvases[index]!;
    const lose = canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    lose.loseContext();
    await expect.poll(() => gl.map.get(own)).toBe(false);
    expect(gl.map.get(other)).toBe(true);
    gl.map.renderSync();
    const restored = new Promise((resolve) =>
      canvas.addEventListener("webglcontextrestored", resolve, { once: true }),
    );
    lose.restoreContext();
    await restored;
    gl.map.renderSync();
    expect(gl.map.get(own)).toBe(true);
    expect(gl.map.get(other)).toBe(true);
  }
});

test("a quest draws between the player and the highlighted name layer", () => {
  const player = createPlayerLayer();
  const above = createPlayerLayer();
  above.setZIndex(HIGHLIGHT_LABEL_LAYER_Z);
  const dot = markers(4, 0)[3]!;
  const layer = createObjectiveLayer([dot]);
  const { map, target } = mount([above, layer, player], true);
  const centre = () => [
    ...pixels(map, target).slice((150 * SIZE + 150) * 4, (150 * SIZE + 150) * 4 + 4),
  ];
  const gold = centre();
  expect(gold).toEqual([255, 204, 0, 255]);
  const spot = { x: 0, y: 0, yaw: 0 };
  setPlayer(player, spot, undefined, "");
  expect(centre()).toEqual(gold);
  setPlayer(above, spot, undefined, "");
  expect(centre()).not.toEqual(gold);
});

test("an area's fill and stroke share the icon fade after another level change", async () => {
  const tick = clock();
  const area = { ...markers(2, 0)[1]!, radius: 60 };
  const layer = createObjectiveLayer([], await questArt());
  const { map, target } = mount([layer], true, 1, 2);
  const sample = () => {
    const data = pixels(map, target);
    return [30, 59, -7].map((x) => data[(150 * SIZE + 150 + x) * 4 + 3]!);
  };
  setObjectiveMarkers(layer, [area]);
  expect(sample()).toEqual([0, 0, 0]);
  tick(75);
  const mid = sample();
  setObjectiveMarkers(layer, [{ ...area, level: { number: 2, direction: "up" } }]);
  expect(sample()).toEqual(mid);
  tick(75);
  const full = sample();
  for (const [index, alpha] of mid.entries()) {
    expect(alpha).toBeGreaterThan(0);
    expect(alpha).toBeLessThan(full[index]!);
  }
});

test("changing language or loading and unloading progress invalidates the prepared steps", async () => {
  const marks = markers(40);
  const { gl, canvas } = await pair(marks);
  const scene = glQuestLayer(gl.map)!;
  const original = i18next.language;
  try {
    for (const next of [marks.map((mark) => ({ ...mark, found: true })), marks, marks]) {
      scene.flushAhead();
      const live = scene.stats().live;
      if (next === marks && gl.map.getView().getResolution() === 1) i18next.language = "ar";
      for (const side of [gl, canvas]) {
        setObjectiveMarkers(side.layer, next);
        side.layer.changed();
        side.map.getView().setResolution(side.map.getView().getResolution() === 1 ? 2 : 1);
      }
      expect(same(gl, canvas)).toBeLessThan(CLOSE);
      expect(scene.stats().live).toBeGreaterThan(live);
      expect(scene.fades()).toEqual([]);
    }
  } finally {
    i18next.language = original;
  }
});
