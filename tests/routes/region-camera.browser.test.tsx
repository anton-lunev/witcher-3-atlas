import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { openRegion, param, prepare } from "../agent/fixture.ts";
import { restoreUrl } from "../open-app.ts";
import { watchRegionMap } from "./atlas.ts";

let regionMap: ReturnType<typeof watchRegionMap>;
beforeEach(async () => {
  await prepare();
  regionMap = watchRegionMap();
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(1920, 1080);
});

test("panning and zooming update the URL and save the view for the next visit", async () => {
  await openRegion("/fixture-land?x=30&y=30&res=0.5");
  const view = regionMap().getView();
  view.setCenter([60, 40]);
  await expect.poll(() => param("x")).toBe("60");
  expect(param("y")).toBe("40");
  view.setResolution(1);
  await expect.poll(() => param("res")).toBe("1");
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.view.fixture-land") ?? "null"))
    .toEqual({
      x: 60,
      y: 40,
      res: 1,
    });
});

test("a camera from Back still moves the map", async () => {
  await openRegion("/fixture-land?x=30&y=30&res=0.5");
  const map = regionMap();
  history.pushState(history.state, "", "/fixture-land?x=-40&y=10&res=0.25");
  dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  await expect.poll(() => map.getView().getCenter()).toEqual([-40, 10]);
  expect(map.getView().getResolution()).toBe(0.25);
});

test("the map's last camera does not take the address of the page a link opened", async () => {
  await openRegion("/fixture-land?x=30&y=30&res=0.5");
  const map = regionMap();
  history.pushState(history.state, "", "/items");
  dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  map.getView().setCenter([60, 40]);
  map.renderSync();
  // The write would land within the frame the map rendered in.
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(location.pathname).toBe("/items");
});
