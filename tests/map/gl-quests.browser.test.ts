import { Schema } from "effect";
import i18next from "i18next";
import type BaseLayer from "ol/layer/Base";
import OlMap from "ol/Map";
import { Projection } from "ol/proj";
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
import type { Filters } from "../../src/state/preferences.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";
import { inked, mapPixels } from "./gl-pixels.ts";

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

const pixels = (map: OlMap, target: HTMLElement): Uint8ClampedArray => mapPixels(map, target, SIZE);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const settle = () => wait(50);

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

test("starts moved aside of the pin groups under them answer where the canvas has them", async () => {
  const marks = markers(30, 90);
  const { gl, canvas } = await pair(marks, { pins: true, resolution: 2 });
  expect(gl.map.get(GL_DRAWS_QUESTS)).toBe(true);
  expect(glQuestLayer(canvas.map)).toBeUndefined();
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

test("steps ahead are built at rest, and a wheel zoom draws them with no build in its frames", async () => {
  const { gl } = await pair(markers(40), { pins: true, resolution: 1 });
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
});

test("a lost WebGL context hands the marks to the canvas and a restored one takes them back", async () => {
  const { gl } = await pair(markers(40));
  const layer = glQuestLayer(gl.map)!;
  // No pin layer here, so the only WebGL canvas is the quest layer's.
  const questCanvas = [...gl.target.querySelectorAll("canvas")].find(
    (each) => each.getContext("webgl2") !== null,
  )!;
  const lose = questCanvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
  lose.loseContext();
  await expect.poll(() => gl.map.get(GL_DRAWS_QUESTS)).toBe(false);
  expect(inked(pixels(gl.map, gl.target))).toBeGreaterThan(0);
  const restored = new Promise((resolve) =>
    questCanvas.addEventListener("webglcontextrestored", resolve, { once: true }),
  );
  lose.restoreContext();
  await restored;
  expect(gl.map.get(GL_DRAWS_QUESTS)).toBe(true);
  await settle();
  expect(inked(pixels(gl.map, gl.target))).toBeGreaterThan(0);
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
  const { gl } = await pair(markers(40), { pins: true, resolution: 2 });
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

test("choosing a quest and hovering another start request redraws on GL and canvas", async () => {
  const marks = markers(40);
  const { gl, canvas } = await pair(marks);
  for (const { map, layer } of [gl, canvas]) {
    const hovered = layer
      .getSource()!
      .getFeatures()
      .find((entry) => entry.get("quest") === marks[2]!.quest);
    expect(hovered).toBeDefined();
    const before = layer.getRevision();
    setStartFocus(layer, { chosen: marks[1]!.quest });
    map.renderSync();
    expect(layer.getRevision()).toBeGreaterThan(before);
    const chosen = layer.getRevision();
    setStartFocus(layer, { hovered, objectives: ["o3"] });
    map.renderSync();
    expect(layer.getRevision()).toBeGreaterThan(chosen);
  }
});

test("a removed start leaves both pointer hits and keyboard navigation on GL and canvas", async () => {
  const marks = markers(1, 0);
  const { gl, canvas } = await pair(marks);
  for (const { map, layer } of [gl, canvas]) {
    const visible = () => startsInExtent(map, [-10, -10, 10, 10]);
    const next = () => stepPin(map, [], undefined, undefined, 1)?.stop;
    expect(startAt(map, [150, 150])?.start.get("quest")).toBe(marks[0]!.quest);
    expect(visible()).toHaveLength(1);
    expect(next()).toMatchObject({ start: marks[0]!.quest });
    setObjectiveMarkers(layer, []);
    map.renderSync();
    await expect.poll(visible).toHaveLength(0);
    expect(startAt(map, [150, 150])).toBeUndefined();
    expect(next()).toBeUndefined();
  }
});

test("changing language or loading and unloading progress invalidates the prepared steps", async () => {
  const marks = markers(40);
  const { gl } = await pair(marks);
  const scene = glQuestLayer(gl.map)!;
  const view = gl.map.getView();
  const original = i18next.language;
  try {
    for (const next of [marks.map((mark) => ({ ...mark, found: true })), marks, marks]) {
      scene.flushAhead();
      const live = scene.stats().live;
      if (next === marks && view.getResolution() === 1) i18next.language = "ar";
      setObjectiveMarkers(gl.layer, next);
      gl.layer.changed();
      view.setResolution(view.getResolution() === 1 ? 2 : 1);
      gl.map.renderSync();
      expect(scene.stats().live).toBeGreaterThan(live);
    }
  } finally {
    i18next.language = original;
  }
});
