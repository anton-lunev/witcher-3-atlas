import { Schema } from "effect";
import type BaseLayer from "ol/layer/Base";
import OlMap from "ol/Map";
import View from "ol/View";
import { afterEach, expect, test, vi } from "vitest";
import { InteriorId, type InteriorIndex } from "../../src/data/schema.ts";
import type { Feature as AtlasFeature } from "../../src/data/schema.ts";
import { createIndoorOverlay } from "../../src/interiors/overlay.ts";
import { createFeatureLayer, setLayerIndoor } from "../../src/map/features.ts";
import { attachGlPins, glPinsLayer } from "../../src/map/gl/attach.ts";
import { ENTER_FADE_MS } from "../../src/map/gl/scene.ts";
import { PLAN_FADE_MS } from "../../src/map/gl/plans.ts";
import { GL_DRAWS_PINS } from "../../src/map/zoom-frozen-layer.ts";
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

const mount = (layers: ReadonlyArray<BaseLayer>, gl: boolean, resolution: number) => {
  const target = document.createElement("div");
  target.style.cssText = `width:${WIDTH}px;height:${HEIGHT}px;position:absolute;left:0;top:0`;
  document.body.append(target);
  const map = new OlMap({
    target,
    pixelRatio: 1,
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

const plansOn = (gl: boolean, resolution = 0.125, plans = PLANS()) => {
  const overlay = createIndoorOverlay(plans, "", 0.0625);
  const mountedMap = mount([overlay.layer], gl, resolution);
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
  for (const resolution of [0.125, 0.1875]) {
    const gl = plansOn(true, resolution);
    const canvas = plansOn(false, resolution);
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
