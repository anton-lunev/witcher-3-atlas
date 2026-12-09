import { Cause, Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { regionAtom } from "../../src/data/atlas-data.ts";
import { RegionId } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import {
  layerOf,
  manifestOf,
  NO_ARTWORK,
  POINT_BOUNDS,
  quiet,
  recordImages,
  requestedUrls,
  serve,
} from "../browser.ts";
import { openApp, restoreUrl, saveUrl } from "../open-app.ts";

const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [
      {
        id: "fixture-land",
        manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
        nameStringIds: ["9000000"],
      },
      {
        id: "outdoor-only",
        manifest: "data/regions/outdoor-only/manifest.bbbbbbbbbbbbbbbb.json",
        nameStringIds: [],
      },
      {
        id: "point-land",
        manifest: "data/regions/point-land/manifest.eeeeeeeeeeeeeeee.json",
        nameStringIds: [],
      },
      // listed, but the host has no such file: every request for it is a 404
      {
        id: "gone-land",
        manifest: "data/regions/gone-land/manifest.ffffffffffffffff.json",
        nameStringIds: [],
      },
    ],
    locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
    coverage: "data/coverage.dddddddddddddddd.json",
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": manifestOf("fixture-land", [
    layerOf("regional"),
    layerOf("outdoor"),
  ]),
  "/data/regions/outdoor-only/manifest.bbbbbbbbbbbbbbbb.json": manifestOf("outdoor-only", [
    { _tag: "Unavailable", kind: "regional", reason: "not-in-build" },
    layerOf("outdoor"),
  ]),
  "/data/regions/point-land/manifest.eeeeeeeeeeeeeeee.json": manifestOf(
    "point-land",
    NO_ARTWORK,
    POINT_BOUNDS,
  ),
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: { "9000000": "Fixture Land" },
  },
};

beforeEach(() => {
  saveUrl();
  serve(FILES);
  recordImages();
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});
const radio = (name: string) => page.getByRole("radio", { name });
// Longer than a `moveend` takes to arrive.

test("the home page lists the regions by name and a link opens one", async () => {
  await openApp("/");
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.home.regions }))
    .toBeVisible();
  await expect.element(page.getByRole("link", { name: "outdoor-only" })).toBeVisible();
  await page.getByRole("link", { name: "Fixture Land" }).click();
  await expect.element(page.getByRole("heading", { level: 2, name: "Fixture Land" })).toBeVisible();
  await expect.element(page.getByRole("application", { name: en.map.label })).toBeVisible();
  expect(location.pathname).toBe("/fixture-land");
});

test("a URL with a view and a layer opens at that view", async () => {
  await openApp("/fixture-land?x=100&y=50&res=4&layer=outdoor");
  await expect.element(radio(en.map.layer.outdoor)).toBeChecked();
  await expect.element(page.getByRole("application", { name: en.map.label })).toBeVisible();
  // the map echoes the same view back, so the URL is unchanged
  await quiet();
  expect(location.search).toBe("?x=100&y=50&res=4&layer=outdoor");
});

test("without a view the fitted view is written to the URL without a new history entry", async () => {
  const entries = history.length;
  await openApp("/fixture-land");
  await expect.poll(() => location.search).toBe("?x=0&y=0&res=2");
  expect(history.length).toBe(entries);
  await expect.element(radio(en.map.layer.regional)).toBeChecked();
});

test("an invalid layer falls back to the regional map and an invalid number to the fitted view", async () => {
  await openApp("/fixture-land?x=east&y=50&res=4&layer=satellite");
  await expect.element(radio(en.map.layer.regional)).toBeChecked();
  await expect.poll(() => location.search).toBe("?x=0&y=0&res=2");
});

test("a camera outside the region is clamped", async () => {
  await openApp("/fixture-land?x=99999&y=10&res=1000");
  await expect.poll(() => location.search).toBe("?x=256&y=10&res=8");
});

test("a camera zoomed in beyond the limit is clamped", async () => {
  // The limit is half the finest resolution of 4 m per pixel. The centre is kept,
  // so the view was clamped, not replaced by the fitted one.
  await openApp("/fixture-land?x=100&y=50&res=0.0001");
  await expect.poll(() => location.search).toBe("?x=100&y=50&res=2");
});

test("a clamped camera is written to the URL once and then left alone", async () => {
  const { router } = await openApp("/fixture-land?x=99999&y=10&res=1000");
  // The region page loads its manifest after this, so no write is missed.
  const writes: Array<string> = [];
  router.history.subscribe(({ location: written }) => writes.push(written.search));
  await expect.poll(() => location.search).toBe("?x=256&y=10&res=8");
  await quiet();
  expect(writes).toEqual(["?x=256&y=10&res=8"]);
  expect(location.search).toBe("?x=256&y=10&res=8");
});

test("a region whose bounds have no area and that has no artwork opens on a finite view", async () => {
  await openApp("/point-land");
  await expect.element(page.getByRole("heading", { level: 2, name: "point-land" })).toBeVisible();
  await expect.element(page.getByRole("application", { name: en.map.label })).toBeVisible();
  // the bounds grow to 512 m around their centre; the coarsest view without artwork is 1 m per pixel
  await expect.poll(() => location.search).toBe("?x=100&y=50&res=1");
});

test("a layer switch writes the layer, replaces the history entry and keeps the view", async () => {
  await openApp("/fixture-land?x=100&y=50&res=4");
  await expect.element(radio(en.map.layer.regional)).toBeChecked();
  const entries = history.length;
  await radio(en.map.layer.outdoor).click();
  await expect.poll(() => location.search).toBe("?x=100&y=50&res=4&layer=outdoor");
  await expect.element(radio(en.map.layer.outdoor)).toBeChecked();
  expect(history.length).toBe(entries);
});

test("a region with one layer ignores a request for the other", async () => {
  await openApp("/outdoor-only?layer=regional");
  await expect.element(page.getByRole("heading", { level: 2, name: "outdoor-only" })).toBeVisible();
  await expect.element(radio(en.map.layer.outdoor)).toBeChecked();
  await expect.element(radio(en.map.layer.regional)).toBeDisabled();
  await expect
    .element(radio(en.map.layer.regional))
    .toHaveAccessibleDescription(en.map.layer.unavailable);
});

test("an unknown region shows the not-found state and a way home", async () => {
  await openApp("/atlantis");
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.region.notFound }))
    .toBeVisible();
  await expect
    .element(page.getByRole("main").getByRole("link", { name: en.nav.home }))
    .toBeVisible();
});

test("a region the entry lists whose manifest answers 404 is a failed load, not an unknown region", async () => {
  await openApp("/gone-land");
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.region.loadFailed }))
    .toBeVisible();
  expect(page.getByRole("heading", { level: 2, name: en.region.notFound }).query()).toBeNull();
});

const requestsFor = (spy: ReturnType<typeof serve>, url: string): number =>
  requestedUrls(spy).filter((requested) => requested === url).length;
const nav = (name: string) => page.getByRole("navigation").getByRole("link", { name });

test("a region that failed to load is requested again when its page is opened again", async () => {
  const manifest = "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json";
  const spy = serve(FILES, { [manifest]: 500 });
  await openApp("/fixture-land");
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.region.loadFailed }))
    .toBeVisible();
  // the request and its one retry
  expect(requestsFor(spy, manifest)).toBe(2);
  serve(FILES);
  await nav(en.nav.home).click();
  await page.getByRole("link", { name: "Fixture Land" }).click();
  await expect.element(page.getByRole("heading", { level: 2, name: "Fixture Land" })).toBeVisible();
  expect(requestsFor(spy, manifest)).toBe(3);
});

test("an entry manifest that failed to load is requested again when the home page is opened again", async () => {
  const spy = serve(FILES, { "/atlas.json": 500 });
  await openApp("/");
  await expect.element(page.getByText(en.home.noData)).toBeVisible();
  expect(requestsFor(spy, "/atlas.json")).toBe(2);
  serve(FILES);
  await nav(en.nav.about).click();
  await expect.element(page.getByRole("heading", { name: en.about.heading })).toBeVisible();
  await nav(en.nav.home).click();
  await expect.element(page.getByRole("link", { name: "Fixture Land" })).toBeVisible();
  expect(page.getByText(en.home.noData).query()).toBeNull();
  // the entry and the strings atoms both read it again, and share the one request
  expect(requestsFor(spy, "/atlas.json")).toBe(3);
});

test("a layer switch keeps the same map", async () => {
  await openApp("/fixture-land?x=100&y=50&res=4");
  await expect.element(radio(en.map.layer.regional)).toBeChecked();
  await expect.poll(() => document.querySelector(".atlas-map .ol-viewport")).not.toBeNull();
  const viewport = document.querySelector(".atlas-map .ol-viewport");
  await radio(en.map.layer.outdoor).click();
  await expect.poll(() => location.search).toBe("?x=100&y=50&res=4&layer=outdoor");
  await quiet();
  expect(document.querySelector(".atlas-map .ol-viewport")).toBe(viewport);
  expect(document.querySelectorAll(".ol-viewport")).toHaveLength(1);
});

test("a load that fails without a typed error says so instead of loading forever", async () => {
  // The page asks again for a failure it mounts with. That request never
  // answers, so the defect stays the failure on show.
  vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise<Response>(() => {}));
  // A defect, which carries no typed error.
  const registry = AtomRegistry.make({
    initialValues: [
      [
        regionAtom(Schema.decodeSync(RegionId)("fixture-land")),
        AsyncResult.failure(Cause.die("boom")),
        { skipInitialRun: true },
      ],
    ],
  });
  await openApp("/fixture-land", registry);
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.region.loadFailed }))
    .toBeVisible();
});

test("/about is still the about page", async () => {
  await openApp("/about");
  await expect.element(page.getByRole("heading", { name: en.about.heading })).toBeVisible();
});
