/// <reference types="@vitest/browser-playwright" />
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import OlMap from "ol/Map";
import { Projection } from "ol/proj";
import VectorSource from "ol/source/Vector";
import View from "ol/View";
import { afterEach, expect, test } from "vitest";
import { ZoomFrozenLayer } from "../../src/map/zoom-frozen-layer.ts";

const targets: Array<HTMLElement> = [];
afterEach(() => {
  for (const target of targets.splice(0)) target.remove();
});

const mount = async (step?: number) => {
  const target = document.createElement("div");
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
  document.body.append(target);
  targets.push(target);
  const layer = new ZoomFrozenLayer(
    { source: new VectorSource({ features: [new Feature(new Point([0, 0]))] }) },
    step,
  );
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
  });
  const map = new OlMap({ target, view, controls: [], layers: [layer] });
  await new Promise((resolve) => map.once("rendercomplete", resolve));
  const built: Array<number | undefined> = [];
  layer.on("postrender", () => {
    if (view.getAnimating()) built.push(layer.builtResolution());
  });
  view.animate({ resolution: 0.25, duration: 600 });
  await expect.poll(() => view.getAnimating()).toBe(false);
  return { built, layer };
};

test("a zoom keeps the layer at the resolution it began at, and builds it there on landing", async () => {
  const { built, layer } = await mount();
  expect(built.length).toBeGreaterThan(3);
  expect(new Set(built)).toEqual(new Set([1]));
  await expect.poll(() => layer.builtResolution()).toBe(0.25);
});

test("a step builds the layer again each time the zoom has moved that far", async () => {
  const { built } = await mount(0.5);
  const steps = [...new Set(built)];
  // Two octaves in half-octave steps: about four builds before the landing.
  expect(steps.length).toBeGreaterThanOrEqual(3);
  for (const [at, resolution] of steps.entries()) {
    const before = steps[at - 1] ?? 1;
    expect(Math.abs(Math.log2(resolution! / before))).toBeGreaterThanOrEqual(at === 0 ? 0 : 0.5);
  }
});
