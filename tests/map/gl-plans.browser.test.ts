import { Schema } from "effect";
import type BaseLayer from "ol/layer/Base";
import OlMap from "ol/Map";
import View from "ol/View";
import { afterEach, expect, test, vi } from "vitest";
import { InteriorId, type InteriorIndex } from "../../src/data/schema.ts";
import type { Feature as AtlasFeature } from "../../src/data/schema.ts";
import { createIndoorOverlay } from "../../src/interiors/overlay.ts";
import { pinAt } from "../../src/map/selection.ts";
import {
  createFeatureLayer,
  drawnClusters,
  setLayerHover,
  setLayerIndoor,
  setLayerSplitResolution,
  pinClusterSource,
  setLayerProgress,
} from "../../src/map/features.ts";
import { attachGlPins, glPinsLayer } from "../../src/map/gl/attach.ts";
import { ENTER_FADE_MS } from "../../src/map/gl/scene.ts";
import { PLAN_FADE_MS } from "../../src/map/gl/plans.ts";
import { GL_DRAWS_PINS } from "../../src/map/zoom-frozen-layer.ts";
import i18next from "i18next";
import { EMPTY_ALIASES } from "../../src/state/feature-progress.ts";
import { EMPTY_PROGRESS, featureProgressKey } from "../../src/state/progress-model.ts";
import type { Filters } from "../../src/state/preferences.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";
import { cavePiece, feature, floor, index, interior, rect } from "../builders.ts";

const id = Schema.decodeSync(InteriorId);
const WIDTH = 400;
const HEIGHT = 300;
const DEFAULT: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] };

const mounted: Array<{ readonly map: OlMap; readonly target: HTMLElement; detach: () => void }> =
  [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const { map, target, detach } of mounted.splice(0)) {
    detach();
    map.setTarget(undefined);
    target.remove();
  }
});

// A picture with edges and a grid, so sampling and placement both show in a comparison.
function gridPicture(size: number, colour: string): string {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  context.fillStyle = colour;
  context.fillRect(0, 0, size, size);
  context.strokeStyle = "#202020";
  context.lineWidth = 4;
  for (let at = 16; at < size; at += 32) {
    context.beginPath();
    context.moveTo(at, 0);
    context.lineTo(at, size);
    context.moveTo(0, at);
    context.lineTo(size, at);
    context.stroke();
  }
  context.strokeRect(2, 2, size - 4, size - 4);
  return canvas.toDataURL("image/png");
}

// A picture at the fixture scale of 8 px per metre, turned by `yaw` degrees.
const square = (
  name: string,
  x: number,
  metres: number,
  minZ: number,
  colour: string,
  yaw = 0,
) => ({
  ...floor(
    name,
    `fixture_${name}`,
    { x, y: 0 },
    yaw,
    rect(x - metres / 2, -metres / 2, x + metres / 2, metres / 2),
    minZ,
    minZ + 2.5,
  ),
  image: { path: gridPicture(metres * 8, colour), width: metres * 8, height: metres * 8 },
});

const PLANS = (): InteriorIndex =>
  index([
    cavePiece("cave", square("cave.t", -8, 24, 0, "#4060c0")),
    interior("house", [square("house.1", 10, 12, 5, "#c08040", 30)]),
  ]);
const LEVELS = new Map([
  [id("cave"), 0],
  [id("house"), 0],
]);

const mount = (
  layers: ReadonlyArray<BaseLayer>,
  gl: boolean,
  resolution: number,
  pixelRatio = 1,
) => {
  const target = document.createElement("div");
  target.style.cssText = `width:${WIDTH}px;height:${HEIGHT}px;position:absolute;left:0;top:0`;
  document.body.append(target);
  const map = new OlMap({
    target,
    pixelRatio,
    controls: [],
    interactions: [],
    layers: [...layers],
    view: new View({ center: [0, 0], resolution, minResolution: 0.0625 }),
  });
  const detach = gl ? attachGlPins(map) : () => {};
  const entry = { map, target, detach };
  mounted.push(entry);
  map.renderSync();
  return entry;
};

const plansOn = (gl: boolean, resolution = 0.125, plans = PLANS(), pixelRatio = 1) => {
  const overlay = createIndoorOverlay(plans, "", 0.0625);
  const mountedMap = mount([overlay.layer], gl, resolution, pixelRatio);
  overlay.show(LEVELS, id("house"));
  return { ...mountedMap, overlay };
};

// The map's canvases composed as the page shows them, read in the task that drew them, since
// a WebGL canvas without preserveDrawingBuffer is cleared once the page composites it.
const pixels = (map: OlMap, target: HTMLElement): Uint8ClampedArray => {
  map.renderSync();
  const out = new OffscreenCanvas(WIDTH, HEIGHT).getContext("2d")!;
  for (const canvas of target.querySelectorAll("canvas")) {
    if (canvas.width === 0) continue;
    out.drawImage(canvas, 0, 0, WIDTH, HEIGHT);
  }
  return out.getImageData(0, 0, WIDTH, HEIGHT).data;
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

const alphaAt = (data: Uint8ClampedArray, x: number, y: number): number =>
  data[(Math.round(y) * WIDTH + Math.round(x)) * 4 + 3]!;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Both maps draw every picture once it has loaded; the canvas loads its images as it draws.
const settled = async (one: ReturnType<typeof plansOn>, other: ReturnType<typeof plansOn>) => {
  for (const { map, target } of [one, other])
    await expect
      .poll(() => inked(pixels(map, target)), { timeout: 5000 })
      .toBeGreaterThan(WIDTH * HEIGHT * 0.15);
  await expect
    .poll(() => differing(pixels(one.map, one.target), pixels(other.map, other.target)), {
      timeout: 5000,
    })
    .toBeLessThan(WIDTH * HEIGHT * 0.01);
};

test("the GL layer draws the indoor plans the canvas draws, a turned house over a cave, with its shade", async () => {
  for (const [resolution, ratio] of [
    [0.125, 1],
    [0.1875, 1],
    [0.1875, 2],
  ] as const) {
    const gl = plansOn(true, resolution, PLANS(), ratio);
    const canvas = plansOn(false, resolution, PLANS(), ratio);
    expect(gl.map.get(GL_DRAWS_PINS)).toBe(true);
    expect(glPinsLayer(canvas.map)).toBeUndefined();
    await settled(gl, canvas);
    const drawn = pixels(gl.map, gl.target);
    expect(inked(drawn)).toBeGreaterThan(WIDTH * HEIGHT * 0.15);
    // Within a few edge pixels: the card filters the picture where the canvas resamples it.
    expect(differing(drawn, pixels(canvas.map, canvas.target))).toBeLessThan(WIDTH * HEIGHT * 0.01);
    const { plans } = glPinsLayer(gl.map)!.stats();
    expect(plans.textures).toBe(2);
    expect(plans.bytes).toBeGreaterThan(0);
    for (const each of [gl, canvas]) each.overlay.show(LEVELS, id("cave"));
    await expect
      .poll(() => alphaAt(pixels(gl.map, gl.target), WIDTH / 2 - 21 / resolution, HEIGHT / 2))
      .toBeGreaterThan(0);
    await settled(gl, canvas);
  }
});

test("a plan crossing its zoom limit fades in instead of appearing at once", async () => {
  const { map, target } = plansOn(true, 0.75);
  const scene = glPinsLayer(map)!;
  // Within an octave of the limit the textures load ahead, so the fade starts on the crossing.
  await expect.poll(() => scene.stats().plans.textures, { timeout: 5000 }).toBe(2);
  const house = [WIDTH / 2 + 10 / 0.4, HEIGHT / 2] as const;
  expect(alphaAt(pixels(map, target), ...house)).toBe(0);
  map.getView().setResolution(0.4);
  const first = alphaAt(pixels(map, target), ...house);
  expect(first).toBeLessThan(200);
  await wait(PLAN_FADE_MS + 50);
  expect(alphaAt(pixels(map, target), ...house)).toBeGreaterThan(first);
  expect(alphaAt(pixels(map, target), ...house)).toBe(Math.round(255 * 0.85));
});

test("a lost WebGL context hands the plans to the canvas and a restored one takes them back", async () => {
  const gl = plansOn(true);
  const canvas = plansOn(false);
  await settled(gl, canvas);
  const glCanvas = [...gl.target.querySelectorAll("canvas")].find(
    (each) => each.getContext("webgl2") !== null,
  )!;
  const lose = glCanvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
  lose.loseContext();
  await expect.poll(() => gl.map.get(GL_DRAWS_PINS)).toBe(false);
  await settled(gl, canvas);
  const restored = new Promise((resolve) =>
    glCanvas.addEventListener("webglcontextrestored", resolve, { once: true }),
  );
  lose.restoreContext();
  await restored;
  expect(gl.map.get(GL_DRAWS_PINS)).toBe(true);
  await settled(gl, canvas);
  expect(glPinsLayer(gl.map)!.stats().plans.textures).toBe(2);
});

test("?pins=canvas keeps the plans on the canvas", async () => {
  history.replaceState(null, "", `${location.pathname}?pins=canvas`);
  try {
    const { map, target } = plansOn(true);
    expect(glPinsLayer(map)).toBeUndefined();
    await expect
      .poll(() => inked(pixels(map, target)), { timeout: 5000 })
      .toBeGreaterThan(WIDTH * HEIGHT * 0.15);
  } finally {
    history.replaceState(null, "", location.pathname);
  }
});

test("a level change redraws the level badges and fades in the pins it shows, never remaking the pin lists", async () => {
  const art = await pinArtSet(["NoticeBoard", "Whetstone"]);
  // `a` lies on the ground floor, `b` upstairs, `c` on a floor without a picture. With every level
  // shown a level change only turns badges; with one level shown it hides and shows `a` and `b`.
  const a = feature("a", "NoticeBoard", -60, 0);
  const b = feature("b", "Whetstone", 0, 0);
  const c = feature("c", "NoticeBoard", 60, 0);
  const levelOf = (pin: AtlasFeature) => ({
    plan: "house",
    building: true,
    unpictured: pin === c,
    levelNumbers: [1, 3],
    level: pin === a ? 0 : pin === b ? 1 : undefined,
    number: pin === a ? 1 : pin === b ? 3 : 2,
    place: "ground" as const,
  });
  const make = () => {
    const layer = createFeatureLayer([a, b, c], DEFAULT, art);
    setLayerIndoor(layer, { levelOf, shown: new Map([["house", 0]]), allLevels: true });
    return layer;
  };
  const glLayer = make();
  const canvasLayer = make();
  const gl = mount([glLayer], true, 1);
  const canvas = mount([canvasLayer], false, 1);
  await wait(50);
  const scene = glPinsLayer(gl.map)!;
  scene.flushAhead();
  const at = (pin: AtlasFeature): readonly [number, number] => [
    WIDTH / 2 + pin.position.x + 7,
    HEIGHT / 2,
  ];
  const same = () =>
    expect(differing(pixels(gl.map, gl.target), pixels(canvas.map, canvas.target))).toBeLessThan(
      WIDTH * HEIGHT * 0.005,
    );
  same();

  const lists = scene.stats().listsMade;
  const badges = scene.stats().badgesMade;
  for (const indoor of [
    { levelOf, shown: new Map([["house", 1]]), allLevels: true },
    { levelOf, shown: new Map<string, number>(), allLevels: true },
    { levelOf, shown: new Map([["house", 0]]), allLevels: true },
  ]) {
    setLayerIndoor(glLayer, indoor);
    setLayerIndoor(canvasLayer, indoor);
    same();
  }
  expect(scene.stats().listsMade).toBe(lists);
  expect(scene.stats().badgesMade).toBeGreaterThan(badges);
  const beforeProgress = scene.stats().badgesMade;
  for (const layer of [glLayer, canvasLayer])
    setLayerProgress(
      layer,
      {
        ...EMPTY_PROGRESS,
        entries: { [featureProgressKey(c.id)]: { manual: { source: "manual", state: "found" } } },
      },
      EMPTY_ALIASES,
      false,
    );
  same();
  expect(scene.stats().badgesMade).toBeGreaterThan(beforeProgress);
  const beforeLanguage = scene.stats().badgesMade;
  const original = i18next.language;
  try {
    i18next.language = "ar";
    canvasLayer.changed();
    same();
    expect(scene.stats().badgesMade).toBeGreaterThan(beforeLanguage);
  } finally {
    i18next.language = original;
    canvasLayer.changed();
  }

  for (const layer of [glLayer, canvasLayer])
    setLayerIndoor(layer, { levelOf, shown: new Map([["house", 0]]) });
  same();
  // Upstairs shows `b`, which fades in, while `a` is gone at once.
  for (const layer of [glLayer, canvasLayer])
    setLayerIndoor(layer, { levelOf, shown: new Map([["house", 1]]) });
  const first = pixels(gl.map, gl.target);
  expect(alphaAt(first, ...at(a))).toBe(0);
  expect(alphaAt(first, ...at(b))).toBeLessThan(128);
  await wait(ENTER_FADE_MS + 50);
  expect(alphaAt(pixels(gl.map, gl.target), ...at(b))).toBe(255);
  same();
});

test("a cold chosen plan appears whole while an ordinary late picture fades and a zoom can reverse it", async () => {
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const { map, target, overlay } = plansOn(true);
  overlay.show(LEVELS, id("house"), id("house"));
  await expect.poll(() => glPinsLayer(map)!.stats().plans.textures).toBe(2);
  const alpha = (x: number) =>
    alphaAt(pixels(map, target), WIDTH / 2 + x / map.getView().getResolution()!, HEIGHT / 2);
  expect(alpha(10)).toBe(217);
  expect(alpha(-8)).toBe(0);
  now += PLAN_FADE_MS / 2;
  expect(alpha(-8)).toBeCloseTo(191, 0);
  map.getView().beginInteraction();
  map.getView().setResolution(1.6);
  expect(alpha(-8)).toBeCloseTo(191, 0);
  now += PLAN_FADE_MS / 2;
  expect(alpha(-8)).toBeCloseTo(48, 0);
  map.getView().setResolution(1.4);
  expect(alpha(-8)).toBeCloseTo(48, 0);
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  expect(alpha(-8)).toBe(255);
  map.getView().endInteraction(0);
});

test("a shared picture loads once, and a hidden overlay cancels its outstanding fetch", async () => {
  const plans = index(
    ["house", "other"].map((name, i) =>
      interior(name, [square(name + ".1", i * 12, 12, 5, "#c08040")]),
    ),
  );
  const fetches = vi.spyOn(window, "fetch").mockImplementation(
    (_url, options) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      }),
  );
  const { map, overlay } = plansOn(true, 0.125, plans);
  overlay.show(
    new Map([
      [id("house"), 0],
      [id("other"), 0],
    ]),
    undefined,
  );
  map.renderSync();
  expect(fetches).toHaveBeenCalledTimes(1);
  overlay.layer.setVisible(false);
  map.renderSync();
  expect(fetches.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
});

test("a transparent arrival takes no hit and hover, another level change and reduced motion respect its fade", async () => {
  const art = await pinArtSet(["NoticeBoard"]);
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const a = feature("a", "NoticeBoard", -50, 0);
  const b = feature("b", "NoticeBoard", 50, 0);
  const layer = createFeatureLayer([a, b], DEFAULT, art);
  const levelOf = (pin: AtlasFeature) => ({
    plan: pin.id,
    building: true,
    unpictured: false,
    levelNumbers: [1, 2],
    level: 1,
    number: 2,
    place: "above" as const,
  });
  const show = (one: number, two: number) =>
    setLayerIndoor(layer, {
      levelOf,
      shown: new Map([
        [a.id, one],
        [b.id, two],
      ]),
    });
  show(0, 0);
  const { map, target } = mount([layer], true, 1);
  const alpha = (x: number) => alphaAt(pixels(map, target), WIDTH / 2 + x + 7, HEIGHT / 2);
  show(1, 0);
  expect(alpha(-50)).toBe(0);
  expect(pinAt(map, [WIDTH / 2 - 50, HEIGHT / 2])).toBeUndefined();
  now += ENTER_FADE_MS / 4;
  expect(alpha(-50)).toBeCloseTo(64, 0);
  expect(pinAt(map, [WIDTH / 2 - 50, HEIGHT / 2])).toBeDefined();
  setLayerHover(layer, drawnClusters(layer)[0]);
  expect(alpha(-50)).toBeLessThan(150);
  setLayerHover(layer, undefined);
  show(1, 1);
  expect(alpha(-50)).toBeGreaterThan(50);
  expect(alpha(-50)).toBeLessThan(80);
  expect(alpha(50)).toBe(0);
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  expect(alpha(-50)).toBe(255);
  expect(alpha(50)).toBe(255);
});

test("a zoom splitting a newly shown group does not reveal its gliding pins at full opacity", async () => {
  const art = await pinArtSet(["NoticeBoard"]);
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const layer = createFeatureLayer(
    [-12, 12].map((x) => feature(String(x), "NoticeBoard", x, 0)),
    DEFAULT,
    art,
  );
  setLayerSplitResolution(layer, 0.5);
  const levelOf = () => ({
    plan: "house",
    building: true,
    unpictured: false,
    levelNumbers: [1, 2],
    level: 1,
    number: 2,
    place: "above" as const,
  });
  const show = (level: number) =>
    setLayerIndoor(layer, { levelOf, shown: new Map([["house", level]]) });
  show(0);
  const { map, target } = mount([layer], true, 1);
  show(1);
  map.renderSync();
  now += ENTER_FADE_MS / 5;
  map.getView().setResolution(0.5);
  const data = pixels(map, target);
  expect(pinClusterSource(layer)?.motion?.glides).toHaveLength(2);
  expect(inked(data)).toBeGreaterThan(0);
  expect(
    data.reduce((peak, channel, i) => (i % 4 === 3 ? Math.max(peak, channel) : peak), 0),
  ).toBeLessThan(130);
});

test("a joined cave level replaces its pieces, and the chosen next level draws immediately", async () => {
  const cave = index([
    cavePiece("cave", { ...square("cave_1", 0, 12, 0, "#ff0000"), level: 0 }),
    cavePiece("east", { ...square("cave_2", 3, 12, 0, "#ff0000"), level: 0 }),
    cavePiece("upper", { ...square("cave_3", 0, 12, 5, "#0000ff"), level: 1 }),
  ]);
  const plans: InteriorIndex = {
    ...cave,
    levelImages: [
      {
        interior: id("cave"),
        level: 0,
        image: { path: gridPicture(96, "#00ff00"), width: 96, height: 96 },
        centre: cave.interiors[0]!.floors[0]!.centre,
        metresPerPixel: 0.125,
      },
    ],
  };
  vi.spyOn(Date, "now").mockReturnValue(Date.now());
  const { map, target, overlay } = plansOn(true, 0.125, plans);
  const centre = () => {
    const at = (WIDTH * (HEIGHT / 2 + 8) + WIDTH / 2 + 8) * 4;
    return [...pixels(map, target).slice(at, at + 4)];
  };
  const show = (level: number) =>
    overlay.show(new Map([[id("cave"), level]]), undefined, id("cave"));
  show(0);
  await expect.poll(centre).toEqual([0, 255, 0, 255]);
  expect(glPinsLayer(map)!.stats().plans.drawn).toBe(1);
  show(1);
  await expect.poll(centre).toEqual([0, 0, 255, 255]);
  show(0);
  expect(centre()).toEqual([0, 255, 0, 255]);
  overlay.show(new Map(), undefined);
  expect(centre()).toEqual([0, 0, 0, 0]);
});

test("the canvas and GL include a cave at its exact upper resolution limit", async () => {
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  for (const gl of [true, false]) {
    const { map, target } = plansOn(gl, 1.5);
    await expect.poll(() => inked(pixels(map, target))).toBeGreaterThan(100);
    map.getView().setResolution(1.501);
    expect(inked(pixels(map, target))).toBe(0);
  }
});
