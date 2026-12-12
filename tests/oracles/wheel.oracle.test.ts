// WheelZoom and zoomBy share a view. Only uninterrupted notches share a target (docs/ui.md §8).
// We compare the view at input, at virtual frames and after idle, outside the browser's event dispatch.
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import type OlMap from "ol/Map";
import MapBrowserEvent from "ol/MapBrowserEvent";
import View from "ol/View";
import { vi } from "vitest";
import { zoomBy } from "../../src/map/motion.ts";
import { WheelZoom } from "../../src/map/wheel-zoom.ts";

const notch = fc.constantFrom(-900, -300, -100, -20, 20, 100, 300, 900);
const inputs = fc.record({
  start: fc.integer({ min: 0, max: 5 }),
  first: notch,
  last: notch,
  gap: fc.integer({ min: 0, max: 30 }),
  after: fc.integer({ min: 0, max: 29 }),
  button: fc.constantFrom(-1, 1),
  again: fc.boolean(),
  offset: fc.integer({ min: 10, max: 120 }),
});
type Input = typeof inputs extends fc.Arbitrary<infer T> ? T : never;

const cap = (zoom: number) => Math.max(0, Math.min(5, zoom));
const step = (delta: number) => Math.max(-2, Math.min(2, -delta / 300));
const rounded = (n: number) => Math.round(n * 1e8) / 1e8;

// At 4 ms per frame, a single 120 ms easeOut has this much resolution left to travel.
// The replacement button starts its own ease from that frame, even for a reversal.
function shown(start: number, target: number, frames: number) {
  const remaining = (1 - frames / 30) ** 3;
  return -Math.log2(remaining * 2 ** -start + (1 - remaining) * 2 ** -target);
}

class Scroll extends Event {
  static DOM_DELTA_LINE = 1;
  static DOM_DELTA_PAGE = 2;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  constructor(delta: number, mode: number, pinch: boolean) {
    super("wheel", { cancelable: true });
    this.deltaY = delta;
    this.deltaMode = mode;
    this.ctrlKey = pinch;
  }
}

// Only the host is simulated. OpenLayers owns animation, cancellation callbacks and interaction hints.
function camera(start: number, offset: number, reduced: boolean) {
  vi.useFakeTimers({ now: 1000, toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) =>
    setTimeout(() => frame(Date.now()), 4),
  );
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  vi.stubGlobal("WheelEvent", Scroll);
  const view = new View({
    center: [0, 0],
    zoom: start,
    resolutions: [32, 16, 8, 4, 2, 1],
    enableRotation: false,
  });
  const zoom = () => view.getZoom()!;
  const anchor = () => view.getCenter()![0]! + offset * view.getResolution()!;
  const map = {
    getView: () => view,
    getCoordinateFromPixel: () => [anchor(), 0],
  } as unknown as OlMap;
  const wheel = new WheelZoom();
  wheel.setMap(map);
  const scroll = (delta: number, mode = 0, pinch = false) => {
    const event = new MapBrowserEvent(
      "wheel",
      map,
      new Scroll(delta, mode, pinch) as unknown as WheelEvent,
    );
    event.pixel = [200 + offset, 200];
    wheel.handleEvent(event);
  };
  const advance = (frames: number) => vi.advanceTimersByTime(frames * 4);
  return { view, wheel, zoom, anchor, scroll, advance };
}
type Camera = ReturnType<typeof camera>;

function law(
  id: string,
  statement: string,
  model: (input: Input) => unknown,
  run: (cam: Camera, input: Input) => unknown,
  wrong: unknown,
  reduced = false,
) {
  oracleProperty({
    id,
    owns: [
      "src/map/wheel-zoom.ts#WheelZoom.handleEvent",
      "src/map/wheel-zoom.ts#WheelZoom.setMap",
      "src/map/motion.ts#zoomBy",
    ],
    law: {
      statement,
      authority: "docs/ui.md §8, owner 2026-12-12 (D17)",
      limits:
        "Six octave levels, horizontal pointer offsets, 4 ms frames and a controlled wheel event source.",
    },
    histories: {
      arbitrary: inputs,
      fixedSeeds: [5303],
      runs: 48,
      states: ["zoom out", "zoom in"],
      constructed: [
        {
          name: "reversal",
          enters: ["zoom out"],
          build: (h): Input => ({
            ...h,
            start: 2,
            first: 100,
            last: -100,
            gap: 12,
            after: 12,
            button: 1,
            again: false,
          }),
        },
        {
          name: "before callbacks",
          enters: ["zoom in"],
          build: (h): Input => ({
            ...h,
            start: 2,
            first: -100,
            last: -100,
            gap: 12,
            after: 0,
            button: 1,
            again: false,
          }),
        },
        {
          name: "late turn and second press",
          enters: ["zoom in"],
          build: (h): Input => ({
            ...h,
            start: 4,
            first: -300,
            last: 20,
            gap: 26,
            after: 12,
            button: 1,
            again: true,
          }),
        },
      ],
    },
    reached: ({ first }) => [first < 0 ? "zoom in" : "zoom out"],
    model,
    driver: (h, observe) => {
      try {
        const cam = camera(h.start, h.offset, reduced);
        observe("view", run(cam, h));
        cam.wheel.setMap(null);
      } finally {
        vi.useRealTimers();
        vi.unstubAllGlobals();
      }
    },
    check: (_, trace, expected) => differs("view", id, trace[0]?.value, expected) ?? pass,
    calibrations: [
      {
        name: "wrong wheel result",
        law: id,
        history: { constructed: "reversal" },
        corrupt: () => [{ checkpoint: "view", value: wrong }],
      },
    ],
  });
}

law(
  "wheel-units",
  "A line is 40 pixels, a page is 300 and a single tick moves at most two levels.",
  ({ start, first }) =>
    [40, 300, Math.abs(first)].map((pixels) =>
      rounded(cap(start + step(Math.sign(first) * pixels))),
    ),
  ({ view, zoom, scroll, advance }, { start, first }) =>
    [1, 2, 0].map((mode) => {
      view.setZoom(start);
      scroll(mode === 0 ? first : Math.sign(first), mode);
      advance(32);
      return rounded(zoom());
    }),
  [2, 2, 2],
);

law(
  "wheel-stack",
  "Uninterrupted ticks stack on the constrained target, even if the first animation has not landed.",
  ({ start, first, last }) => rounded(cap(cap(start + step(first)) + step(last))),
  ({ scroll, advance, zoom }, { first, last, gap }) => {
    scroll(first);
    advance(gap);
    scroll(last);
    advance(32);
    return rounded(zoom());
  },
  2.33333333,
);

law(
  "wheel-cancel",
  "A cancelled wheel target is never reused. The next tick starts at the shown button zoom.",
  ({ first, last, gap, after, button, again }) => {
    const interrupted = shown(2, 2 + Math.sign(-first) / 3, gap);
    const base = again ? interrupted + button : interrupted;
    const screen = shown(base, cap(base + button), after);
    const target = cap(screen + step(last));
    return [rounded(screen), rounded(shown(screen, target, 1)), rounded(target)];
  },
  ({ view, scroll, advance, zoom }, { first, last, gap, after, button, again }) => {
    view.setZoom(2);
    scroll(Math.sign(first) * 100);
    advance(gap);
    zoomBy(view, button);
    if (again) {
      advance(32);
      zoomBy(view, button);
    }
    advance(after);
    const before = zoom();
    scroll(last);
    advance(1);
    const firstFrame = zoom();
    advance(31);
    return [rounded(before), rounded(firstFrame), rounded(zoom())];
  },
  [2.4, 2.3, 2],
);

law(
  "wheel-button-restart",
  "A button interrupted by a wheel tick cannot contribute its old target to another press.",
  ({ button, after }) => rounded(shown(2, 2 + button, after) + button),
  ({ view, scroll, advance, zoom }, { button, after, last }) => {
    view.setZoom(2);
    zoomBy(view, button);
    advance(after);
    scroll(last);
    // Both inputs arrive before OpenLayers can post its cancellation callback.
    zoomBy(view, button);
    advance(32);
    return rounded(zoom());
  },
  4,
);

law(
  "wheel-pinch",
  "A Ctrl-wheel pinch interrupts a notch immediately and releases its interaction on idle.",
  ({ first, after, last }) => {
    const screen = shown(2, 2 + Math.sign(-first) / 3, after);
    const pinched = rounded(screen - Math.sign(last) / 10);
    return [pinched, true, pinched, false];
  },
  ({ view, scroll, advance, zoom }, { first, after, last }) => {
    view.setZoom(2);
    scroll(Math.sign(first) * 100);
    advance(after);
    scroll(Math.sign(last) * 10, 0, true);
    const immediate = [rounded(zoom()), view.getInteracting()];
    advance(32);
    return [...immediate, rounded(zoom()), view.getInteracting()];
  },
  [2, false, 2, false],
);

law(
  "wheel-anchor",
  "Every frame keeps the same world point under a stationary pointer through a reversal.",
  () => true,
  ({ scroll, advance, anchor }, { first, gap }) => {
    const initial = anchor();
    scroll(first);
    for (let i = 0; i < gap + 32; i++) {
      if (i === gap) scroll(-first);
      advance(1);
      if (!(Math.abs(anchor() - initial) <= 1e-7)) return false;
    }
    return true;
  },
  false,
);

law(
  "wheel-bounds",
  "Every animated frame stays within the zoom limits, including a late reversal.",
  () => true,
  ({ scroll, advance, zoom }, { first, gap, last }) => {
    scroll(first);
    for (let frame = 0; frame < gap + 32; frame++) {
      if (frame === gap) scroll(last);
      advance(1);
      if (!(Math.abs(zoom() - cap(zoom())) <= 1e-8)) return false;
    }
    return true;
  },
  false,
);

law(
  "wheel-reduced",
  "Reduced motion applies both ticks immediately and holds one interaction until 80 ms idle.",
  ({ start, first, last }) => {
    const one = cap(start + step(first));
    return [rounded(one), rounded(cap(one + step(last))), false, true, false];
  },
  ({ scroll, advance, zoom, view }, { first, last, gap }) => {
    scroll(first);
    const one = zoom();
    advance(gap % 20);
    scroll(last);
    const two = zoom();
    const animating = view.getAnimating();
    advance(19);
    const held = view.getInteracting();
    advance(1);
    return [rounded(one), rounded(two), animating, held, view.getInteracting()];
  },
  [2, 2, true, false, false],
  true,
);

law(
  "wheel-release",
  "A trackpad scroll releases on idle or removal and cannot end another interaction.",
  () => [true, false, true],
  ({ scroll, advance, wheel, view }, { first, gap, again }) => {
    scroll(Math.sign(first) * 2);
    advance(gap % 20);
    const held = view.getInteracting();
    if (again) wheel.setMap(null);
    else advance(20);
    const released = view.getInteracting();
    view.beginInteraction();
    advance(32);
    const independent = view.getInteracting();
    view.endInteraction(0);
    return [held, released, independent];
  },
  [true, true, false],
);
