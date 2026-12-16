import View from "ol/View";
import { Projection } from "ol/proj";
import { expect, onTestFinished, test, vi } from "vitest";
import { applyCamera, readCamera } from "../../src/map/camera.ts";

const projection = new Projection({
  code: "atlas:test",
  units: "m",
  extent: [-256, -256, 256, 256],
});

test("the camera is rounded for the URL, and applying the rounded values back does not move the view", () => {
  const view = new View({ projection, center: [-20.04, 30.26], resolution: 0.33333 });
  expect(readCamera(view)).toEqual({ x: -20, y: 30.3, res: 0.333 });
  applyCamera(view, { x: -20, y: 30.3, res: 0.333 });
  expect(view.getCenter()).toEqual([-20.04, 30.26]);
  expect(view.getResolution()).toBe(0.33333);
});

test("a different camera moves the view", () => {
  const view = new View({ projection, center: [0, 0], resolution: 1 });
  applyCamera(view, { x: 100, y: 50, res: 0.5 });
  expect(view.getCenter()).toEqual([100, 50]);
  expect(view.getResolution()).toBe(0.5);
});

test("a camera from elsewhere stops a running move, so the move's end does not pull the view back", () => {
  // Node has no frames; the move only has to be running.
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  const view = new View({ projection, center: [0, 0], resolution: 1 });
  view.animate({ center: [-200, -200], duration: 10_000 });
  applyCamera(view, { x: 100, y: 50, res: 0.5 });
  expect(view.getAnimating()).toBe(false);
  expect(view.getCenter()).toEqual([100, 50]);
});
