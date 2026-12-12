import View from "ol/View";
import { afterEach, expect, test, vi } from "vitest";
import { MOVE_DURATION_MS, ZOOM_DURATION_MS, moveTo, zoomBy } from "../../src/map/motion.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

// OpenLayers reads Date.now(). A delayed frame can otherwise finish the zoom before cancellation.
const clock = () => {
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  return async (ms: number) => {
    now += ms;
    await new Promise((resolve) => requestAnimationFrame(resolve));
  };
};

const view = () => new View({ center: [0, 0], zoom: 2, minZoom: 0, maxZoom: 4 });

test("a zoom button after a cancelled zoom steps from where the view stopped", async () => {
  const advance = clock();
  const camera = view();
  zoomBy(camera, 1);
  await advance(ZOOM_DURATION_MS / 2);
  camera.cancelAnimations();
  // OpenLayers reports the cancel on a later task.
  await new Promise((resolve) => setTimeout(resolve));
  const stopped = camera.getZoom()!;
  expect(stopped).toBeGreaterThan(2);
  expect(stopped).toBeLessThan(3);
  camera.animate({ center: [5, 0], duration: MOVE_DURATION_MS * 4 });
  zoomBy(camera, 1);
  await advance(MOVE_DURATION_MS * 4);
  expect(camera.getAnimating()).toBe(false);
  expect(camera.getZoom()).toBeCloseTo(stopped + 1, 5);
});

test("a zoom button at the limit leaves a pan in flight alone", async () => {
  const advance = clock();
  const camera = view();
  camera.setZoom(4);
  moveTo(camera, [10, 0]);
  await advance(MOVE_DURATION_MS / 2);
  zoomBy(camera, 1);
  expect(camera.getAnimating()).toBe(true);
  await advance(MOVE_DURATION_MS / 2);
  expect(camera.getAnimating()).toBe(false);
  expect(camera.getCenter()).toEqual([10, 0]);
  expect(camera.getZoom()).toBe(4);
});

test("a second press during a zoom stacks onto its target", async () => {
  const advance = clock();
  const camera = view();
  zoomBy(camera, 1);
  zoomBy(camera, 1);
  await advance(ZOOM_DURATION_MS);
  expect(camera.getAnimating()).toBe(false);
  expect(camera.getZoom()).toBe(4);
});
