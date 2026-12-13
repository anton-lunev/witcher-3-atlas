/// <reference types="@vitest/browser-playwright" />
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import OlMap from "ol/Map";
import { Projection } from "ol/proj";
import VectorSource from "ol/source/Vector";
import Style from "ol/style/Style";
import View from "ol/View";
import { afterEach, expect, test, vi } from "vitest";
import { ZoomFrozenLayer } from "../../src/map/zoom-frozen-layer.ts";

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
const mount = (resolution: number, step?: number, maxResolution?: number) => {
  const target = document.createElement("div");
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
  document.body.append(target);
  targets.push(target);
  const styled: Array<number> = [];
  const layer = new ZoomFrozenLayer(
    {
      source: new VectorSource({ features: [new Feature(new Point([0, 0]))] }),
      style: (_, at) => {
        styled.push(at);
        return new Style();
      },
      ...(maxResolution === undefined ? {} : { maxResolution }),
    },
    step,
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
