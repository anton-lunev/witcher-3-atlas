import { Schema } from "effect";
import type BaseLayer from "ol/layer/Base";
import OlMap from "ol/Map";
import View from "ol/View";
import { afterEach, expect, test, vi } from "vitest";
import { InteriorId, type InteriorIndex } from "../../src/data/schema.ts";
import type { Feature as AtlasFeature } from "../../src/data/schema.ts";
import { createIndoorOverlay } from "../../src/interiors/overlay.ts";
import { pinAt } from "../../src/map/selection.ts";
import { createFeatureLayer, setLayerIndoor, setLayerProgress } from "../../src/map/features.ts";
import { attachGlPins, glPinsLayer } from "../../src/map/gl/attach.ts";
import { ENTER_FADE_MS } from "../../src/map/gl/scene.ts";
import { GL_DRAWS_PINS } from "../../src/map/zoom-frozen-layer.ts";
import i18next from "i18next";
import { EMPTY_ALIASES } from "../../src/state/feature-progress.ts";
import { EMPTY_PROGRESS, featureProgressKey } from "../../src/state/progress-model.ts";
import type { Filters } from "../../src/state/preferences.ts";
import "../../src/index.css";
import { holdClock, pinArtSet, settled } from "../browser.ts";
import { cavePiece, feature, floor, index, interior, rect } from "../builders.ts";
import { inked, mapPixels } from "./gl-pixels.ts";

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

test("a late WebGL handoff releases an unfinished canvas plan", () => {
  const overlay = createIndoorOverlay(PLANS(), "", 0.0625);
  overlay.show(LEVELS, id("house"));
  const entry = mount([overlay.layer], false, 0.125);
  expect(entry.map.getLoadingOrNotReady()).toBe(true);
  entry.detach = attachGlPins(entry.map);
  entry.map.renderSync();
  expect(entry.map.get(GL_DRAWS_PINS)).toBe(true);
  expect(entry.map.getLoadingOrNotReady()).toBe(false);
});

const pixels = (map: OlMap, target: HTMLElement): Uint8ClampedArray =>
  mapPixels(map, target, WIDTH, HEIGHT);

const alphaAt = (data: Uint8ClampedArray, x: number, y: number): number =>
  data[(Math.round(y) * WIDTH + Math.round(x)) * 4 + 3]!;

// The pictures load as the map draws them.
const drawsPlans = async ({ map, target }: ReturnType<typeof plansOn>) =>
  expect.poll(() => inked(pixels(map, target))).toBeGreaterThan(0);

test("the GL layer draws the indoor plans, and the cave's part beyond the house once the cave is chosen", async () => {
  for (const [resolution, ratio] of [
    [0.125, 1],
    [0.1875, 1],
    [0.1875, 2],
  ] as const) {
    const gl = plansOn(true, resolution, PLANS(), ratio);
    expect(gl.map.get(GL_DRAWS_PINS)).toBe(true);
    await drawsPlans(gl);
    const scene = glPinsLayer(gl.map)!;
    await expect.poll(() => scene.stats().plans.textures).toBe(2);
    expect(scene.stats().plans.bytes).toBeGreaterThan(0);
    gl.overlay.show(LEVELS, id("cave"));
    await expect
      .poll(() => alphaAt(pixels(gl.map, gl.target), WIDTH / 2 - 21 / resolution, HEIGHT / 2))
      .toBeGreaterThan(0);
  }
});

test("a lost WebGL context hands the plans to the canvas and a restored one takes them back", async () => {
  const gl = plansOn(true);
  await drawsPlans(gl);
  const glCanvas = [...gl.target.querySelectorAll("canvas")].find(
    (each) => each.getContext("webgl2") !== null,
  )!;
  const lose = glCanvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
  lose.loseContext();
  await expect.poll(() => gl.map.get(GL_DRAWS_PINS)).toBe(false);
  await drawsPlans(gl);
  const restored = new Promise((resolve) =>
    glCanvas.addEventListener("webglcontextrestored", resolve, { once: true }),
  );
  lose.restoreContext();
  await restored;
  expect(gl.map.get(GL_DRAWS_PINS)).toBe(true);
  await drawsPlans(gl);
  expect(glPinsLayer(gl.map)!.stats().plans.textures).toBe(2);
});

test("a level change redraws the level badges and shows the pins of the level, never remaking the pin lists", async () => {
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
  const glLayer = createFeatureLayer([a, b, c], DEFAULT, art);
  setLayerIndoor(glLayer, { levelOf, shown: new Map([["house", 0]]), allLevels: true });
  const gl = mount([glLayer], true, 1);
  await settled();
  const scene = glPinsLayer(gl.map)!;
  scene.flushAhead();
  const at = (pin: AtlasFeature): readonly [number, number] => [
    WIDTH / 2 + pin.position.x + 7,
    HEIGHT / 2,
  ];
  const draw = () => gl.map.renderSync();
  draw();

  const lists = scene.stats().listsMade;
  const badges = scene.stats().badgesMade;
  for (const indoor of [
    { levelOf, shown: new Map([["house", 1]]), allLevels: true },
    { levelOf, shown: new Map<string, number>(), allLevels: true },
    { levelOf, shown: new Map([["house", 0]]), allLevels: true },
  ]) {
    setLayerIndoor(glLayer, indoor);
    draw();
  }
  expect(scene.stats().listsMade).toBe(lists);
  expect(scene.stats().badgesMade).toBeGreaterThan(badges);
  const beforeProgress = scene.stats().badgesMade;
  setLayerProgress(
    glLayer,
    {
      ...EMPTY_PROGRESS,
      entries: { [featureProgressKey(c.id)]: { manual: { source: "manual", state: "found" } } },
    },
    EMPTY_ALIASES,
    false,
  );
  draw();
  expect(scene.stats().badgesMade).toBeGreaterThan(beforeProgress);
  const beforeLanguage = scene.stats().badgesMade;
  const original = i18next.language;
  try {
    i18next.language = "ar";
    draw();
    expect(scene.stats().badgesMade).toBeGreaterThan(beforeLanguage);
  } finally {
    i18next.language = original;
  }

  setLayerIndoor(glLayer, { levelOf, shown: new Map([["house", 0]]) });
  draw();
  // Upstairs shows `b`, while `a` is gone at once.
  const advance = holdClock();
  setLayerIndoor(glLayer, { levelOf, shown: new Map([["house", 1]]) });
  expect(alphaAt(pixels(gl.map, gl.target), ...at(a))).toBe(0);
  await advance(ENTER_FADE_MS);
  expect(alphaAt(pixels(gl.map, gl.target), ...at(b))).toBeGreaterThan(0);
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

test("a pin a level change brings takes no hit until it is drawn", async () => {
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
  const { map } = mount([layer], true, 1);
  show(1, 0);
  map.renderSync();
  expect(pinAt(map, [WIDTH / 2 - 50, HEIGHT / 2])).toBeUndefined();
  now += ENTER_FADE_MS / 4;
  map.renderSync();
  expect(pinAt(map, [WIDTH / 2 - 50, HEIGHT / 2])).toBeDefined();
});

test("a joined cave level replaces its pieces and the overlay clears when hidden", async () => {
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
  const { map, target, overlay } = plansOn(true, 0.125, plans);
  const drawn = () => inked(pixels(map, target)) > 0;
  const show = (level: number) =>
    overlay.show(new Map([[id("cave"), level]]), undefined, id("cave"));
  show(0);
  await expect.poll(drawn).toBe(true);
  expect(glPinsLayer(map)!.stats().plans.drawn).toBe(1);
  show(1);
  await expect.poll(drawn).toBe(true);
  await expect.poll(() => glPinsLayer(map)!.stats().plans.textures).toBe(2);
  show(0);
  await expect.poll(drawn).toBe(true);
  overlay.show(new Map(), undefined);
  expect(drawn()).toBe(false);
});

test("the canvas and GL include a cave at its exact upper resolution limit", async () => {
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  for (const gl of [true, false]) {
    const { map, target } = plansOn(gl, 1.5);
    await expect.poll(() => inked(pixels(map, target))).toBeGreaterThan(0);
    map.getView().setResolution(1.501);
    expect(inked(pixels(map, target))).toBe(0);
  }
});
