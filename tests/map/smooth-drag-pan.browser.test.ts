import { easeOut } from "ol/easing";
import DragPan from "ol/interaction/DragPan";
import KeyboardPan from "ol/interaction/KeyboardPan";
import PinchZoom from "ol/interaction/PinchZoom";
import Kinetic from "ol/Kinetic";
import OlMap from "ol/Map";
import View from "ol/View";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { SmoothDragPan } from "../../src/map/smooth-drag-pan.ts";
import { WheelZoom } from "../../src/map/wheel-zoom.ts";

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

const mount = (pan: DragPan, view = new View({ center: [0, 0], resolution: 1 })) => {
  const target = document.createElement("div");
  target.style.cssText = "width: 400px; height: 400px";
  document.body.append(target);
  const map = new OlMap({
    target,
    view,
    controls: [],
    interactions: [pan, new PinchZoom(), new KeyboardPan(), new WheelZoom()],
  });
  onTestFinished(() => map.dispose());
  map.renderSync();
  return { map, view };
};

const pointer = (type: string, x: number, y: number, pointerId = 1, pointerType = "touch") =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    pointerId,
    pointerType,
    isPrimary: pointerId === 1,
    button: 0,
  });

// A touch drag of `steps` moves of `px` each, one per 10 ms, let go at the last one.
const throwMap = (
  map: OlMap,
  px: number,
  steps = 6,
  pointerType = "touch",
  release = "pointerup",
) => {
  const { left, top } = map.getViewport()!.getBoundingClientRect();
  let x = left + 100;
  const y = top + 200;
  const viewport = map.getViewport()!;
  viewport.dispatchEvent(pointer("pointerdown", x, y, 1, pointerType));
  for (let step = 0; step < steps; step += 1) {
    now += 10;
    x += px;
    viewport.dispatchEvent(pointer("pointermove", x, y, 1, pointerType));
  }
  viewport.dispatchEvent(pointer(release, x, y, 1, pointerType));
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

test("an arrow key takes over from a mouse fling at the current centre", async () => {
  hold();
  const { map, view } = mount(new SmoothDragPan());
  throwMap(map, 20, 6, "mouse");
  await frame(60);
  const at = view.getCenter()![0]!;
  expect(at).toBeLessThan(-100);
  map
    .getTargetElement()!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  await frame(650);
  expect(view.getCenter()![0]).toBeCloseTo(at + 128);
});

test("a cancelled drag ends interaction without a throw", () => {
  hold();
  const { map, view } = mount(new SmoothDragPan());
  throwMap(map, 20, 6, "touch", "pointercancel");
  expect(view.getInteracting()).toBe(false);
  expect(view.getAnimating()).toBe(false);
});

test("a shortened throw toward the map edge keeps its release speed", async () => {
  hold();
  const { map, view } = mount(
    new SmoothDragPan(),
    new View({
      center: [0, 0],
      resolution: 1,
      extent: [-300, -300, 300, 300],
      constrainOnlyCenter: true,
    }),
  );
  throwMap(map, 20);
  await frame(8);
  expect(view.getCenter()![0]).toBeCloseTo(-100 - 200 * easeOut(8 / 300));
  await frame(300);
  expect(view.getAnimating()).toBe(false);
  expect(view.getCenter()).toEqual([-300, 0]);
});

test("a pinch ending across two map elements never flings the midpoint", () => {
  hold();
  const { map, view } = mount(new SmoothDragPan());
  const viewport = map.getViewport()!;
  const canvas = document.createElement("canvas");
  viewport.append(canvas);
  viewport.dispatchEvent(pointer("pointerdown", 80, 100));
  canvas.dispatchEvent(pointer("pointerdown", 160, 100, 2));
  for (let x = 180; x <= 260; x += 20) {
    now += 10;
    canvas.dispatchEvent(pointer("pointermove", x, 100, 2));
  }
  // OpenLayers 10.11.0 drops a tracked pointer with a different target on pointerup.
  canvas.dispatchEvent(pointer("pointerup", 260, 100, 2));
  viewport.dispatchEvent(pointer("pointerup", 80, 100));
  expect(view.getInteracting()).toBe(false);
  expect(view.getAnimating()).toBe(false);
});

test("a pinch cannot throw from a lifted finger, but the remaining finger can pan and throw", async () => {
  hold();
  const { map, view } = mount(new SmoothDragPan());
  const viewport = map.getViewport()!;
  viewport.dispatchEvent(pointer("pointerdown", 80, 100));
  viewport.dispatchEvent(pointer("pointerdown", 160, 100, 2));
  for (let x = 180; x <= 240; x += 20) {
    now += 10;
    viewport.dispatchEvent(pointer("pointermove", x, 100, 2));
  }
  viewport.dispatchEvent(pointer("pointerup", 240, 100, 2));
  expect(view.getAnimating()).toBe(false);
  expect(view.getInteracting()).toBe(true);
  const resolution = view.getResolution()!;
  for (let x = 90; x <= 140; x += 10) {
    now += 10;
    viewport.dispatchEvent(pointer("pointermove", x, 100));
  }
  const at = view.getCenter()![0]!;
  const idle = vi.fn();
  view.on("change", () => {
    if (!view.getInteracting() && !view.getAnimating()) idle();
  });
  viewport.dispatchEvent(pointer("pointerup", 140, 100));
  expect(idle).not.toHaveBeenCalled();
  expect(view.getAnimating()).toBe(true);
  await frame(650);
  expect(view.getCenter()![0]).toBeCloseTo(at - 190 * resolution);
});

test.each(["press", "wheel"])("a new %s interrupts a throw", async (input) => {
  hold();
  const { map, view } = mount(new SmoothDragPan());
  throwMap(map, 20);
  await frame(48);
  map.renderSync();
  const at = view.getCenter();
  const viewport = map.getViewport()!;
  const { left, top } = viewport.getBoundingClientRect();
  if (input === "press") viewport.dispatchEvent(pointer("pointerdown", 100, 100));
  else
    viewport.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        deltaY: -300,
        clientX: left + 200,
        clientY: top + 200,
      }),
    );
  await frame(650);
  expect(view.getCenter()).toEqual(at);
  expect(view.getResolution()).toBeCloseTo(input === "press" ? 1 : 0.5);
});
