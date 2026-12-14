import { easeOut } from "ol/easing";
import DragPan from "ol/interaction/DragPan";
import Kinetic from "ol/Kinetic";
import OlMap from "ol/Map";
import View from "ol/View";
import { afterEach, expect, test, vi } from "vitest";
import { SmoothDragPan } from "../../src/map/smooth-drag-pan.ts";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

// OpenLayers' kinetic sample and animations read Date.now().
let now = 0;
const hold = () => {
  now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
};

const mount = (pan: DragPan) => {
  const target = document.createElement("div");
  target.style.cssText = "width: 400px; height: 400px";
  document.body.append(target);
  const view = new View({ center: [0, 0], resolution: 1 });
  const map = new OlMap({ target, view, controls: [], interactions: [pan] });
  map.renderSync();
  return { map, view };
};

const pointer = (type: string, x: number, y: number) =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    pointerId: 1,
    pointerType: "touch",
    isPrimary: true,
    button: 0,
  });

// A touch drag of `steps` moves of `px` each, one per 10 ms, let go at the last one.
const throwMap = (map: OlMap, px: number, steps = 6) => {
  const { left, top } = map.getViewport()!.getBoundingClientRect();
  let x = left + 100;
  const y = top + 200;
  map.getViewport()!.dispatchEvent(pointer("pointerdown", x, y));
  for (let step = 0; step < steps; step += 1) {
    now += 10;
    x += px;
    document.dispatchEvent(pointer("pointermove", x, y));
  }
  document.dispatchEvent(pointer("pointerup", x, y));
};

const frame = async (ms: number) => {
  now += ms;
  await new Promise((resolve) => requestAnimationFrame(resolve));
};

const frames = async (map: OlMap, view: View) => {
  const start = view.getCenter()![0]!;
  const moves: Array<number> = [];
  while (view.getAnimating()) {
    await frame(8);
    map.renderSync();
    moves.push(start - view.getCenter()![0]!);
  }
  return moves;
};

test("a thrown map leaves the finger at the finger's speed and goes as far as OpenLayers' throw", async () => {
  hold();
  const { map, view } = mount(new SmoothDragPan());
  const released = view.getCenter()![0]!;
  // 20 px per 10 ms: 2 px per ms.
  throwMap(map, 20);
  const dropped = released - view.getCenter()![0]!;
  expect(dropped).toBe(100);
  expect(view.getAnimating()).toBe(true);
  const moves = await frames(map, view);
  // The first 8 ms move about 16 px, as the finger did: 2 px per ms.
  expect(moves[0]! / 8).toBeCloseTo(2, 1);
  // OpenLayers' throw: (minimum speed − speed) ÷ decay = (0.05 − 2) ÷ −0.005 = 390 px.
  expect(moves.at(-1)).toBeCloseTo(390, 6);
  // 3 × 390 ÷ 2 = 585 ms, in 8 ms frames.
  expect(moves.length).toBe(Math.ceil(585 / 8));
});

test("OpenLayers' own throw lurches ahead of the finger, which this pan fixes", async () => {
  hold();
  const { map, view } = mount(new DragPan({ kinetic: new Kinetic(-0.005, 0.05, 100) }));
  throwMap(map, 20);
  const moves = await frames(map, view);
  // 500 ms for 390 px: it leaves at 3 × 390 ÷ 500 = 2.34 px per ms.
  expect(moves[0]! / 8).toBeCloseTo((390 * easeOut(8 / 500)) / 8, 6);
  expect(moves[0]! / 8).toBeGreaterThan(2.25);
});

test("a gentle throw glides for no less than the shortest fling", async () => {
  hold();
  const { map, view } = mount(new SmoothDragPan());
  // 0.06 px per ms: 2 px of glide, which would otherwise take 100 ms.
  throwMap(map, 0.6, 10);
  const moves = await frames(map, view);
  expect(moves.length).toBe(Math.ceil(180 / 8));
  expect(moves.at(-1)).toBeCloseTo(2, 6);
});

test("under reduced motion a thrown map stops where it is let go", async () => {
  hold();
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) => ({ matches: query === "(prefers-reduced-motion: reduce)" }) as MediaQueryList,
  );
  const { map, view } = mount(new SmoothDragPan());
  throwMap(map, 20);
  expect(view.getAnimating()).toBe(false);
  expect(view.getCenter()).toEqual([-100, 0]);
});
