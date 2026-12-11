import View from "ol/View";
import { expect, test } from "vitest";
import { MOVE_DURATION_MS, ZOOM_DURATION_MS, moveTo, zoomBy } from "../../src/map/motion.ts";

const frame = async () => new Promise((resolve) => requestAnimationFrame(resolve));

const view = () => new View({ center: [0, 0], zoom: 2, minZoom: 0, maxZoom: 4 });

test("a zoom button after a cancelled zoom steps from where the view stopped", async () => {
  const camera = view();
  zoomBy(camera, 1);
  await frame();
  await frame();
  camera.cancelAnimations();
  // OpenLayers reports the cancel on a later task.
  await new Promise((resolve) => setTimeout(resolve));
  const stopped = camera.getZoom()!;
  expect(stopped).toBeGreaterThan(2);
  expect(stopped).toBeLessThan(3);
  camera.animate({ center: [5, 0], duration: MOVE_DURATION_MS * 4 });
  zoomBy(camera, 1);
  await expect.poll(() => camera.getAnimating(), { timeout: MOVE_DURATION_MS * 8 }).toBe(false);
  expect(camera.getZoom()).toBeCloseTo(stopped + 1, 5);
});

test("a zoom button at the limit leaves a pan in flight alone", async () => {
  const camera = view();
  camera.setZoom(4);
  moveTo(camera, [10, 0]);
  await frame();
  zoomBy(camera, 1);
  expect(camera.getAnimating()).toBe(true);
  await expect.poll(() => camera.getAnimating(), { timeout: MOVE_DURATION_MS * 8 }).toBe(false);
  expect(camera.getCenter()).toEqual([10, 0]);
  expect(camera.getZoom()).toBe(4);
});

test("a second press during a zoom stacks onto its target", async () => {
  const camera = view();
  zoomBy(camera, 1);
  zoomBy(camera, 1);
  await expect.poll(() => camera.getAnimating(), { timeout: ZOOM_DURATION_MS * 8 }).toBe(false);
  expect(camera.getZoom()).toBe(4);
});
