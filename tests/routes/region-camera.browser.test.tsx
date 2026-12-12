// A camera write at `moveend` updates the URL without rendering the region page again; only the
// map reads the camera (docs/ui.md section 8).
import OlMap from "ol/Map";
import { afterEach, beforeEach, expect, type MockInstance, test, vi } from "vitest";
import { page } from "vitest/browser";
import { MapFilters } from "../../src/ui/MapFilters.tsx";
import { LeftPanel } from "../../src/ui/MapPanels.tsx";
import { usePageTitle } from "../../src/ui/page-title.ts";
import { openRegion, param, prepare } from "../agent/fixture.ts";
import { quiet } from "../browser.ts";
import { restoreUrl } from "../open-app.ts";

// The region page calls this once per render.
vi.mock(import("../../src/ui/page-title.ts"), { spy: true });
vi.mock(import("../../src/ui/MapFilters.tsx"), { spy: true });
vi.mock(import("../../src/ui/MapPanels.tsx"), { spy: true });

let added: MockInstance<OlMap["addLayer"]>;
// The overview minimap adds layers too, and under load it can mount after the region map.
const regionMap = (): OlMap =>
  (added.mock.contexts as OlMap[]).findLast((map) => map.getInteractions().getLength() > 0)!;
beforeEach(async () => {
  await prepare();
  added = vi.spyOn(OlMap.prototype, "addLayer");
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(1920, 1080);
});

test("panning and zooming write the camera without rendering the region page", async () => {
  await openRegion("/fixture-land?x=30&y=30&res=0.5");
  const map = regionMap();
  const view = map.getView();
  const renders = vi.mocked(usePageTitle).mock.calls.length;
  expect(renders).toBeGreaterThan(0);
  expect(LeftPanel).toHaveBeenCalled();
  expect(MapFilters).toHaveBeenCalled();
  vi.mocked(LeftPanel).mockClear();
  vi.mocked(MapFilters).mockClear();
  view.setCenter([60, 40]);
  await expect.poll(() => param("x")).toBe("60");
  expect(param("y")).toBe("40");
  view.setResolution(1);
  await expect.poll(() => param("res")).toBe("1");
  await quiet();
  expect(vi.mocked(usePageTitle).mock.calls.length).toBe(renders);
  expect(LeftPanel).not.toHaveBeenCalled();
  expect(MapFilters).not.toHaveBeenCalled();
  // The view, stored per region, follows too.
  expect(JSON.parse(localStorage.getItem("atlas.view.fixture-land") ?? "null")).toEqual({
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
