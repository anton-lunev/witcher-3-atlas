/// <reference types="@vitest/browser-playwright" />
import { easeOut } from "ol/easing";
import OlMap from "ol/Map";
import View from "ol/View";
import { Projection } from "ol/proj";
import { afterEach, expect, test, vi } from "vitest";
import { ZOOM_DURATION_MS } from "../../src/map/motion.ts";
import { easeFrom, WheelZoom } from "../../src/map/wheel-zoom.ts";

const targets: Array<HTMLElement> = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const target of targets.splice(0)) target.remove();
});

const mount = (limits: { readonly minResolution?: number } = {}) => {
  const target = document.createElement("div");
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
  document.body.append(target);
  targets.push(target);
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
    ...limits,
  });
  const wheelZoom = new WheelZoom();
  const map = new OlMap({ target, view, controls: [], interactions: [wheelZoom] });
  map.renderSync();
  const viewport = map.getViewport()!;
  const box = viewport.getBoundingClientRect();
  // A small delta reads as a trackpad, which holds one interaction until the scroll goes idle.
  const scroll = () =>
    viewport.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: box.left + 200,
        clientY: box.top + 200,
        deltaY: -2,
      }),
    );
  return { map, view, wheelZoom, scroll };
};

test("removing the wheel zoom mid-scroll ends the interaction it held", async () => {
  const { map, view, wheelZoom, scroll } = mount();
  scroll();
  expect(view.getInteracting()).toBe(true);
  map.removeInteraction(wheelZoom);
  expect(view.getInteracting()).toBe(false);
  // Its idle timer is gone too: an interaction begun elsewhere is not ended by it.
  view.beginInteraction();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(view.getInteracting()).toBe(true);
  view.endInteraction();
});

test("a removed wheel zoom ignores the map it left", async () => {
  const { map, view, wheelZoom, scroll } = mount();
  map.removeInteraction(wheelZoom);
  scroll();
  expect(view.getInteracting()).toBe(false);
  expect(view.getResolution()).toBe(1);
});

test("a trackpad gesture on a constrained view settles toward its last step about the pointer", async () => {
  const target = document.createElement("div");
  target.style.cssText = "width: 400px; height: 400px";
  document.body.append(target);
  targets.push(target);
  const view = new View({ center: [0, 0], zoom: 2, constrainResolution: true });
  const atlas = new OlMap({ target, view, controls: [], interactions: [new WheelZoom()] });
  atlas.renderSync();
  const viewport = atlas.getViewport()!;
  const box = viewport.getBoundingClientRect();
  const pointer = { clientX: box.left + 300, clientY: box.top + 200 };
  const anchor = atlas.getCoordinateFromPixel([300, 200]);
  for (const deltaY of [-2, -2, -2]) {
    viewport.dispatchEvent(
      new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true, ...pointer }),
    );
  }
  const between = view.getZoom()!;
  expect(between).toBeGreaterThan(2);
  expect(between).toBeLessThan(3);
  await expect.poll(() => !view.getInteracting() && !view.getAnimating()).toBe(true);
  expect(view.getZoom()).toBe(3);
  // The point under the pointer stays put.
  const [x, y] = atlas.getPixelFromCoordinate(anchor);
  expect(x).toBeCloseTo(300, 0);
  expect(y).toBeCloseTo(200, 0);
});

// A mouse wheel's notch: a third of a zoom level, animated (docs/ui.md section 8).
const notches = (map: OlMap, pixel: readonly [number, number]) => {
  const viewport = map.getViewport()!;
  const box = viewport.getBoundingClientRect();
  return (deltaY: number) =>
    viewport.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: box.left + pixel[0],
        clientY: box.top + pixel[1],
        deltaY,
      }),
    );
};

interface Sample {
  readonly time: number;
  readonly zoom: number;
  readonly pixel: ReadonlyArray<number>;
}

const record = (map: OlMap, anchor: ReadonlyArray<number>) => {
  const samples: Array<Sample> = [];
  map.on("postrender", () => {
    samples.push({
      time: Date.now(),
      zoom: map.getView().getZoom()!,
      pixel: map.getPixelFromCoordinate([...anchor]),
    });
  });
  return samples;
};

const frames = (map: OlMap, count: number) =>
  new Promise<void>((resolve) => {
    let left = count;
    const next = () => {
      left -= 1;
      if (left <= 0) resolve();
      else map.once("postrender", next);
    };
    map.once("postrender", next);
  });

test("the ease from a slope of 3 is easeOut, and every ease ends at rest on its target", () => {
  for (const t of [0, 0.25, 0.5, 0.75, 1]) expect(easeFrom(3)(t)).toBeCloseTo(easeOut(t), 12);
  for (const slope of [-3, -1, 0, 1.5, 3]) {
    const ease = easeFrom(slope);
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect((ease(1) - ease(1 - 1e-6)) / 1e-6).toBeCloseTo(0, 4);
    expect((ease(1e-6) - ease(0)) / 1e-6).toBeCloseTo(slope, 4);
  }
});

// OpenLayers' animation reads Date.now(), so a held clock makes its steps exact.
const clock = () => {
  let now = 1_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  return async (ms: number) => {
    now += ms;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  };
};

test("a notch mid-zoom carries on from where the view is, at the speed it had", async () => {
  const advance = clock();
  const { map, view } = mount();
  const notch = notches(map, [300, 120]);
  const start = view.getZoom()!;
  notch(-100);
  await advance(44);
  const early = view.getZoom()!;
  await advance(4);
  const at = view.getZoom()!;
  notch(-100);
  // The next ease starts where the view is, not where the last one was headed.
  expect(view.getZoom()).toBe(at);
  await advance(4);
  const next = view.getZoom()!;
  // A restarted easeOut would start at three times the distance left over its length, about
  // three times as fast here.
  expect((next - at) / (at - early)).toBeGreaterThan(0.7);
  expect((next - at) / (at - early)).toBeLessThan(1.3);
  await advance(ZOOM_DURATION_MS);
  expect(view.getAnimating()).toBe(false);
  expect(view.getZoom()).toBeCloseTo(start + 2 / 3, 6);
});

test("a reversal mid-zoom turns the view round without a jump", async () => {
  const advance = clock();
  const { map, view } = mount();
  const notch = notches(map, [120, 300]);
  const start = view.getZoom()!;
  notch(-100);
  await advance(44);
  const early = view.getZoom()!;
  await advance(4);
  const at = view.getZoom()!;
  notch(100);
  notch(100);
  const zooms = [at];
  for (let elapsed = 0; elapsed <= ZOOM_DURATION_MS; elapsed += 4) {
    await advance(4);
    zooms.push(view.getZoom()!);
  }
  expect(view.getAnimating()).toBe(false);
  // The zoom slows and turns: its first step still drifts in, slower; a restarted ease would
  // leap out at once, and no step is larger than the steps before the turn.
  const moves = zooms.slice(1).map((zoom, index) => zoom - zooms[index]!);
  expect(moves[0]).toBeGreaterThan(0);
  expect(moves[0]).toBeLessThan(at - early);
  const turn = moves.findIndex((move) => move < 0);
  expect(turn).toBeGreaterThan(0);
  expect(Math.max(...moves.map(Math.abs))).toBeLessThan(3 * (at - early));
  expect(view.getZoom()).toBeCloseTo(start - 1 / 3, 6);
});

test("the point under the pointer stays put through a burst that reverses", async () => {
  const { map, view } = mount();
  const pixel = [320, 80] as const;
  const notch = notches(map, pixel);
  const samples = record(map, map.getCoordinateFromPixel([...pixel]));
  for (const deltaY of [-100, -100, -100, 100, 100, -100, 100, 100]) {
    notch(deltaY);
    await frames(map, 1);
  }
  await expect.poll(() => view.getAnimating()).toBe(false);
  expect(samples.length).toBeGreaterThan(8);
  for (const {
    pixel: [x, y],
  } of samples) {
    expect(x).toBeCloseTo(pixel[0], 0);
    expect(y).toBeCloseTo(pixel[1], 0);
  }
});

test("a reversal at the zoom-in limit turns back without passing it", async () => {
  const advance = clock();
  // A zoom level in, where OpenLayers puts limits; three notches stop at it, at full speed.
  const minResolution = 0.5;
  const { map, view } = mount({ minResolution });
  const notch = notches(map, [200, 200]);
  notch(-100);
  notch(-100);
  notch(-100);
  await advance(105);
  const resolutions = [view.getResolution()!];
  // A small step back, late in the zoom: its momentum would carry it past the limit.
  notch(20);
  for (let elapsed = 0; elapsed <= ZOOM_DURATION_MS; elapsed += 4) {
    await advance(4);
    resolutions.push(view.getResolution()!);
  }
  expect(view.getAnimating()).toBe(false);
  // The turn still carries on in first, as far as the limit allows.
  expect(resolutions[1]!).toBeLessThan(resolutions[0]!);
  expect(Math.min(...resolutions)).toBeGreaterThanOrEqual(minResolution - 1e-9);
});
