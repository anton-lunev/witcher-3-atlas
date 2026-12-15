/// <reference types="@vitest/browser-playwright" />
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import OlMap from "ol/Map";
import { Projection } from "ol/proj";
import VectorSource from "ol/source/Vector";
import Style from "ol/style/Style";
import View from "ol/View";
import ViewHint from "ol/ViewHint";
import { afterEach, expect, test, vi } from "vitest";
import { createFeatureLayer, setLayerGrouping } from "../../src/map/features.ts";
import { zoomBy } from "../../src/map/motion.ts";
import { createPlaceLabels } from "../../src/map/place-labels.ts";
import { ZoomFrozenLayer } from "../../src/map/zoom-frozen-layer.ts";
import { createObjectiveLayer } from "../../src/quests/objective-layer.ts";
import "../../src/index.css";

const targets: Array<HTMLElement> = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const target of targets.splice(0)) target.remove();
});

// OpenLayers' animation reads Date.now(), so a held clock makes its frames exact.
const clock = () => {
  let now = 1_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  return async (ms: number) => {
    now += ms;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  };
};

// One point at the centre records the resolution used to draw its symbol.
const mount = (
  resolution: number,
  step?: number,
  maxResolution?: number,
  regroup?: (resolution: number) => number,
) => {
  const target = document.createElement("div");
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
  document.body.append(target);
  targets.push(target);
  const styled: Array<number> = [];
  const layer = new ZoomFrozenLayer(
    {
      source: new VectorSource({ features: [new Feature(new Point([0, 0]))] }),
      updateWhileInteracting: true,
      style: (_, at) => {
        styled.push(at);
        return new Style();
      },
      ...(maxResolution === undefined ? {} : { maxResolution }),
    },
    step,
    regroup,
  );
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution,
  });
  const map = new OlMap({ target, view, controls: [], layers: [layer] });
  map.renderSync();
  return { map, view, styled };
};

const zoom = async (
  view: View,
  advance: (ms: number) => Promise<void>,
  resolution: number,
  duration = 600,
) => {
  view.animate({ resolution, duration });
  for (let elapsed = 0; elapsed < duration; elapsed += 16) await advance(16);
  await advance(16);
  expect(view.getAnimating()).toBe(false);
};

test("a zoom reuses pin styles until it lands or uncovers more of the map", async () => {
  const advance = clock();
  const { view, styled } = mount(1);
  styled.length = 0;
  await zoom(view, advance, 0.25, 192);
  expect(styled).toEqual([0.25]);
  styled.length = 0;
  await zoom(view, advance, 1.6, 192);
  expect(styled.pop()).toBe(view.getResolution());
  // Each build covers twice the frame, so zooming out 2.7 octaves needs at most four.
  expect(new Set(styled)).toEqual(new Set([0.25]));
  expect(styled.length).toBeLessThanOrEqual(4);
});

test("symbols change size at half-octave steps during a zoom and finish at the target scale", async () => {
  const advance = clock();
  const { view, styled } = mount(1, 0.5);
  styled.length = 0;
  await zoom(view, advance, 0.25);
  const steps = [...new Set(styled)];
  // Two octaves in half-octave steps, then the landing, which may come sooner.
  expect(steps.length).toBeGreaterThanOrEqual(4);
  expect(steps.at(-1)).toBe(0.25);
  for (const [at, resolution] of steps.slice(1, -1).entries()) {
    expect(Math.abs(Math.log2(resolution / steps[at]!))).toBeGreaterThanOrEqual(0.5);
  }
});

test("a layer that was out of its resolutions starts a zoom at the resolution it comes back at", async () => {
  const advance = clock();
  const { map, view, styled } = mount(0.8, undefined, 1);
  expect(styled).toEqual([0.8]);
  // Out of range at rest: the layer is not rendered and keeps its last build.
  view.setResolution(1.4);
  await advance(16);
  map.renderSync();
  styled.length = 0;
  await zoom(view, advance, 0.5);
  const first = styled[0];
  expect(first).toBeDefined();
  expect(first).toBeLessThan(1);
  expect(first).not.toBe(0.8);
});

// A pinch is an interaction, not an animation: the view's resolution changes on every frame.
const pinch = (map: OlMap, view: View, resolutions: ReadonlyArray<number>) => {
  view.setHint(ViewHint.INTERACTING, 1);
  for (const resolution of resolutions) {
    view.setResolution(resolution);
    map.renderSync();
  }
  view.setHint(ViewHint.INTERACTING, -1);
  map.renderSync();
};

const PINCH = [1.05, 1.1, 1.15, 1.2, 1.25, 1.3, 1.35, 1.4];

test("a pinch builds on every frame, as a drag does, unless a build at either resolution draws the same", () => {
  const live = mount(1);
  live.styled.length = 0;
  pinch(live.map, live.view, PINCH);
  expect(live.styled).toEqual(PINCH);
  // Keyed by quarter octaves, as the grouped pins cluster: a build lasts until the key changes.
  const quarter = (resolution: number) => Math.round(4 * Math.log2(resolution));
  const grouped = mount(1, undefined, undefined, quarter);
  grouped.styled.length = 0;
  pinch(grouped.map, grouped.view, PINCH);
  // The first frame covers twice the view at the old key; after that only a new key builds, each
  // for twice the frame, so the zoom out between keys draws what it uncovers without building.
  expect(grouped.styled.slice(0, -1)).toEqual([1, 1.1, 1.3]);
  // The interaction ends without an animation and the layer is built at the view's resolution.
  expect(grouped.styled.at(-1)).toBe(1.4);
});

test("pins and quest marks reuse a zoom step, and button and keyboard zoom both rebuild on landing", async () => {
  const advance = clock();
  const { map, view } = mount(1);
  const pins = createFeatureLayer([], { hiddenCategories: [], hiddenExpansions: [] }, undefined);
  setLayerGrouping(pins, false);
  const names = createPlaceLabels(pins);
  const quests = createObjectiveLayer([]);
  map.addLayer(pins);
  map.addLayer(names.group);
  map.addLayer(quests);
  map.renderSync();
  const built = (layer: unknown) =>
    layer instanceof ZoomFrozenLayer ? layer.builtResolution() : undefined;
  const labels = names.group.getLayers().getArray();
  // With nothing lit, the lit name layer is hidden and builds nothing.
  const drawn = (layer: (typeof labels)[number]) => (layer.getVisible() ? built(layer) : "hidden");
  // Quest starts move aside once per quarter octave from the finest zoom (docs/ui.md 7.2).
  const quarter = (resolution: number) =>
    Math.round(4 * Math.log2(resolution / view.getMinResolution()));
  view.beginInteraction();
  for (const [resolution, quest] of [
    [0.95, 1],
    [0.9, 0.9],
  ] as const) {
    view.setResolution(resolution);
    map.renderSync();
    expect(built(pins)).toBe(1);
    expect(built(quests)).toBe(quest);
    expect(labels.map(drawn)).toEqual([resolution, resolution, "hidden"]);
  }
  view.endInteraction();
  map.renderSync();
  expect(built(pins)).toBe(0.9);
  for (const action of ["button", "keyboard"]) {
    const start = view.getResolution();
    if (action === "button") zoomBy(view, 1);
    else
      map
        .getTargetElement()!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "-", bubbles: true }));
    await advance(32);
    expect(view.getAnimating()).toBe(true);
    expect(view.getResolution()).not.toBe(start);
    expect(built(pins)).toBe(start);
    expect(quarter(built(quests) ?? 0)).toBe(quarter(view.getResolution() ?? 0));
    const step = built(quests);
    const previous = view.getResolution();
    await advance(1);
    expect(view.getResolution()).not.toBe(previous);
    expect(quarter(view.getResolution() ?? 0)).toBe(quarter(previous ?? 0));
    expect(built(quests)).toBe(step);
    await advance(300);
    expect(view.getAnimating()).toBe(false);
    expect(built(pins)).toBe(view.getResolution());
    expect(built(quests)).toBe(view.getResolution());
  }
  names.dispose();
  map.setTarget(undefined);
});
