import OlMap from "ol/Map";
import View from "ol/View";
import { afterEach, expect, test } from "vitest";
import { WheelZoom } from "../../src/map/wheel-zoom.ts";

let map: OlMap | undefined;
afterEach(() => {
  const target = map?.getTargetElement();
  map?.setTarget(undefined);
  target?.remove();
  map = undefined;
});

test("a trackpad gesture on a constrained view settles toward its last step about the pointer", async () => {
  const target = document.createElement("div");
  target.style.cssText = "width: 400px; height: 400px";
  document.body.append(target);
  const view = new View({ center: [0, 0], zoom: 2, constrainResolution: true });
  const atlas = new OlMap({ target, view, controls: [], interactions: [new WheelZoom()] });
  map = atlas;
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
