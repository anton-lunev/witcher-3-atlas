import { Cause, Effect, Layer, Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  AtlasData,
  atlasRuntime,
  entryAtom,
  ManifestRequestError,
  regionAtom,
  type ManifestError,
} from "../../src/data/atlas-data.ts";
import { RegionId } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { seedAtom } from "../../src/seo/page-atoms.ts";
import {
  layerOf,
  manifestOf,
  NO_ARTWORK,
  POINT_BOUNDS,
  settled,
  recordImages,
  requestedUrls,
  serve,
} from "../browser.ts";
import {
  historyIndex,
  map,
  openApp,
  openView,
  restoreUrl,
  saveUrl,
  viewButton,
} from "../open-app.ts";
import { ATLAS } from "./atlas.ts";

const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    ...ATLAS,
    regions: [
      ...ATLAS.regions,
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
  localStorage.clear();
  saveUrl();
  serve(FILES);
  recordImages();
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

test("the home page lists the regions by name and a link opens one", async () => {
  await openApp("/");
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.home.regions }))
    .toBeVisible();
  await expect.element(page.getByRole("link", { name: "outdoor-only" })).toBeVisible();
  await page.getByRole("link", { name: "Fixture Land" }).click();
  await expect.element(page.getByRole("heading", { level: 2, name: "Fixture Land" })).toBeVisible();
  await expect.element(map()).toBeVisible();
  expect(location.pathname).toBe("/fixture-land");
});

test("a URL with a view opens at that view, and a link from before the one base map drops its layer", async () => {
  await openApp("/fixture-land?x=100&y=50&res=4&layer=outdoor");
  await expect.element(map()).toBeVisible();
  // the map echoes the same view back, without the retired layer
  await expect.poll(() => location.search).toBe("?x=100&y=50&res=4");
  await settled();
  expect(location.search).toBe("?x=100&y=50&res=4");
});

test("without a view the fitted view is written to the URL without a new history entry", async () => {
  const before = historyIndex();
  await openApp("/fixture-land");
  // 512 m fitted to the 414 px wide map
  await expect.poll(() => location.search).toBe("?x=0&y=0&res=1.24");
  expect(historyIndex()).toBe(before);
});

test("an invalid number falls back to the fitted view", async () => {
  await openApp("/fixture-land?x=east&y=50&res=4&layer=satellite");
  await expect.poll(() => location.search).toBe("?x=0&y=0&res=1.24");
});

test("a camera zoomed in beyond the limit is clamped", async () => {
  // The limit is the finest resolution of 4 m per pixel enlarged four times. The centre is kept,
  // so the view was clamped, not replaced by the fitted one.
  await openApp("/fixture-land?x=100&y=50&res=0.0001");
  await expect.poll(() => location.search).toBe("?x=100&y=50&res=1");
});

test("a camera outside the region is clamped once in the URL", async () => {
  const writes: Array<string> = [];
  // Subscribe before paint. The one clamped write can land while `openApp` is still
  // awaiting render, and a subscription after it returns then sees nothing.
  await openApp("/fixture-land?x=99999&y=10&res=1000", AtomRegistry.make(), (router) => {
    router.history.subscribe(({ location: written }) => writes.push(written.search));
  });
  await expect.poll(() => location.search).toBe("?x=256&y=10&res=8");
  await settled();
  expect(writes).toEqual(["?x=256&y=10&res=8"]);
  expect(location.search).toBe("?x=256&y=10&res=8");
});

test("a region whose bounds have no area and that has no artwork opens on a finite view", async () => {
  await openApp("/point-land");
  await expect.element(page.getByRole("heading", { level: 2, name: "point-land" })).toBeVisible();
  await expect.element(map()).toBeVisible();
  // the bounds grow to 512 m around their centre; the coarsest view without artwork is 1 m per pixel
  await expect.poll(() => location.search).toBe("?x=100&y=50&res=1");
});

test("a region with only the outdoor minimap draws it", async () => {
  const requested = recordImages();
  await openApp("/outdoor-only?layer=regional");
  await expect.element(page.getByRole("heading", { level: 2, name: "outdoor-only" })).toBeVisible();
  await expect.poll(() => requested.some((url) => url.includes("/tiles/outdoor-"))).toBe(true);
  expect(requested.some((url) => url.includes("/tiles/regional-"))).toBe(false);
  await expect.poll(() => location.search).not.toContain("layer");
});

test("an unknown region shows the not-found state and a way home", async () => {
  await openApp("/atlantis");
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.region.notFound }))
    .toBeVisible();
  const home = page.getByRole("main").getByRole("link", { name: en.nav.home });
  await expect.element(home).toHaveAttribute("href", "/");
  expect(home.element().hasAttribute("aria-disabled")).toBe(false);
  expect(home.element().hasAttribute("aria-pressed")).toBe(false);
  await home.click();
  await expect.element(page.getByRole("link", { name: "Fixture Land" })).toBeVisible();
});

test("a region the entry lists whose manifest answers 404 is a failed load, not an unknown region", async () => {
  await openApp("/gone-land");
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.region.loadFailed }))
    .toBeVisible();
  expect(page.getByRole("heading", { level: 2, name: en.region.notFound }).query()).toBeNull();
});

const MANIFEST = "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json";
const requestsFor = (spy: ReturnType<typeof serve>, url: string): number =>
  requestedUrls(spy).filter((requested) => requested === url).length;

test("a region that failed to load is requested again when its page is opened again", async () => {
  const spy = serve(FILES, { [MANIFEST]: 500 });
  await openApp("/fixture-land");
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.region.loadFailed }))
    .toBeVisible();
  // the request and its one retry
  expect(requestsFor(spy, MANIFEST)).toBe(2);
  serve(FILES);
  await page.getByRole("link", { name: en.nav.about }).click();
  await page.getByRole("link", { name: en.nav.home }).click();
  await page.getByRole("link", { name: "Fixture Land" }).click();
  await expect.element(page.getByRole("heading", { level: 2, name: "Fixture Land" })).toBeVisible();
  expect(requestsFor(spy, MANIFEST)).toBe(3);
});

test("an entry manifest that failed to load is requested again when the home page is opened again", async () => {
  const spy = serve(FILES, { "/atlas.json": 500 });
  await openApp("/");
  await expect.element(page.getByText(en.home.noData)).toBeVisible();
  expect(requestsFor(spy, "/atlas.json")).toBe(2);
  serve(FILES);
  await page.getByRole("contentinfo").getByRole("link", { name: en.nav.about }).click();
  await expect.element(page.getByRole("heading", { name: en.about.heading })).toBeVisible();
  expect(location.pathname).toBe("/about");
  await page.getByRole("link", { name: en.nav.home }).click();
  await expect.element(page.getByRole("link", { name: "Fixture Land" })).toBeVisible();
  expect(page.getByText(en.home.noData).query()).toBeNull();
  // the entry and the strings atoms both read it again, and share the one request
  expect(requestsFor(spy, "/atlas.json")).toBe(3);
});

test("the region name opens a menu of every region, the current one marked, that the keyboard can use", async () => {
  await page.viewport(1280, 800);
  try {
    await openApp("/fixture-land?x=100&y=50&res=4");
    const trigger = page.getByRole("button", {
      name: en.region.switch.replace("{{name}}", "Fixture Land"),
    });
    await expect.element(trigger).toHaveAttribute("aria-haspopup", "menu");
    await trigger.click();
    const items = page.getByRole("menuitem");
    await expect
      .poll(() => items.elements().map((item) => item.textContent))
      .toEqual(["Fixture Land", "outdoor-only", "point-land", "gone-land"]);
    await expect
      .element(page.getByRole("menuitem", { name: "Fixture Land" }))
      .toHaveAttribute("aria-current", "page");
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("menu")).toBeVisible();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect.poll(() => location.pathname).toBe("/outdoor-only");
    await expect
      .element(page.getByRole("heading", { level: 2, name: "outdoor-only" }))
      .toBeVisible();
  } finally {
    await page.viewport(414, 896);
  }
});

test("the visible Filters fallback closes on the first press when a saved tab is unavailable", async () => {
  await page.viewport(1280, 800);
  try {
    localStorage.setItem("atlas.leftTab", '"gwent"');
    localStorage.setItem("atlas.legendOpen", "true");
    await openApp("/fixture-land");
    const filters = page.getByRole("tab", { name: en.filters.heading });
    await expect.element(filters).toHaveAttribute("aria-selected", "true");
    await filters.click();
    await expect.element(filters).toHaveAttribute("aria-expanded", "false");
  } finally {
    await page.viewport(414, 896);
  }
});

test("the left panel starts on Filters and keeps the visitor's tab", async () => {
  await page.viewport(1280, 800);
  try {
    await openApp("/fixture-land");
    const tab = page.getByRole("tab", { name: en.quests.heading });
    // Below 90 rem a first visit starts closed: Filters is the tab that opens, and none is selected.
    await expect
      .element(page.getByRole("tab", { name: en.filters.heading }))
      .toHaveAttribute("aria-expanded", "false");
    await expect.element(tab).toHaveAttribute("aria-selected", "false");
    await expect.element(tab).not.toHaveAttribute("aria-expanded");
    await tab.click();
    await expect.element(tab).toHaveAttribute("aria-selected", "true");
    await expect.element(tab).toHaveAttribute("aria-expanded", "true");
    await expect.poll(() => localStorage.getItem("atlas.leftTab")).toBe('"quests"');
  } finally {
    await page.viewport(414, 896);
  }
});

for (const [width, height] of [
  [1280, 720],
  [1280, 600],
] as const) {
  test(`at ${width} × ${height} the opened Filters tab shows View and the options it opens`, async () => {
    await page.viewport(width, height);
    try {
      await openApp("/fixture-land");
      const filters = page.getByRole("tab", { name: en.filters.heading });
      const progress = page.getByRole("button", { name: en.progress.settings });
      // Below 90 rem a first visit starts closed, so Your progress waits behind Filters.
      await expect.element(filters).toHaveAttribute("aria-expanded", "false");
      await expect.element(progress).not.toBeInTheDocument();
      await filters.click();
      await expect.element(filters).toHaveAttribute("aria-expanded", "true");
      // Your progress sits in the save invitation; the top keeps View and the options it opens.
      await openView();
      const controls = [
        viewButton(),
        page.getByRole("checkbox", { name: en.filters.groupPins }),
        page.getByRole("checkbox", { name: en.progress.hideFound }),
        page.getByRole("checkbox", { name: en.filters.hideCounts }),
      ];
      for (const control of controls) await expect.element(control).toBeVisible();
    } finally {
      await page.viewport(414, 896);
    }
  });
}

test("the page reads region heading, map, Settings", async () => {
  await openApp("/fixture-land");
  const heading = page.getByRole("heading", { level: 2, name: "Fixture Land" });
  await expect.element(heading).toBeVisible();
  const application = map().element();
  const layers = page.getByRole("button", { name: en.settings.title }).element();
  expect([
    heading.element().compareDocumentPosition(application) & Node.DOCUMENT_POSITION_FOLLOWING,
    application.compareDocumentPosition(layers) & Node.DOCUMENT_POSITION_FOLLOWING,
  ]).toEqual([Node.DOCUMENT_POSITION_FOLLOWING, Node.DOCUMENT_POSITION_FOLLOWING]);
});

const FIXTURE_LAND = Schema.decodeSync(RegionId)("fixture-land");
// A defect carries no typed error.
const DEFECT = Cause.die("boom");
// A data service whose every read dies, so a retry also fails without a typed error.
const DYING = Layer.succeed(
  AtlasData,
  AtlasData.of({
    entry: Effect.die("boom"),
    region: () => Effect.die("boom"),
    features: () => Effect.die("boom"),
    strings: () => Effect.die("boom"),
    catalogStrings: () => Effect.die("boom"),
    legend: Effect.die("boom"),
    interiors: () => Effect.die("boom"),
    quests: () => Effect.die("boom"),
    featuredContainers: () => Effect.die("boom"),
    containers: () => Effect.die("boom"),
    floorContainers: () => Effect.die("boom"),
    herbs: () => Effect.die("boom"),
    merchants: () => Effect.die("boom"),
    monsters: () => Effect.die("boom"),
    bestiary: Effect.die("boom"),
    bestiaryStrings: () => Effect.die("boom"),
    loot: Effect.die("boom"),
    uiElements: Effect.die("boom"),
    pinSymbols: Effect.die("boom"),
    worldView: Effect.die("boom"),
    search: Effect.die("boom"),
    completion: Effect.die("boom"),
    completionKeys: Effect.die("boom"),
    itemCatalog: Effect.die("boom"),
  }),
);
// A registry whose region atom already holds a failure, as after an earlier failed load.
// `useDataAtom` asks again when the page mounts with it.
const failedBefore = (cause: Cause.Cause<ManifestError>, layer?: Layer.Layer<AtlasData>) =>
  AtomRegistry.make({
    initialValues: [
      [regionAtom(FIXTURE_LAND), AsyncResult.failure(cause), { skipInitialRun: true }],
      ...(layer === undefined ? [] : [[atlasRuntime.layer, layer] as const]),
    ],
  });
const failedHeading = () => page.getByRole("heading", { level: 2, name: en.region.loadFailed });

test("while the retry of a failed load is in flight the page shows the loading state, not the old failure", async () => {
  // No request answers, so the retry stays in flight.
  vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise<Response>(() => {}));
  await openApp(
    "/fixture-land",
    failedBefore(Cause.fail(new ManifestRequestError({ url: MANIFEST, status: 500 }))),
  );
  await expect.element(page.getByText(en.region.loading)).toBeVisible();
  await settled();
  expect(failedHeading().query()).toBeNull();
});

test("a prerendered page's region picker keeps its name while the manifest and strings load", async () => {
  const answer = serve(FILES).getMockImplementation();
  if (answer === undefined) throw new Error("No served files");
  let releaseManifest = () => {};
  let releaseStrings = () => {};
  const manifest = new Promise<void>((resolve) => (releaseManifest = resolve));
  const strings = new Promise<void>((resolve) => (releaseStrings = resolve));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes(MANIFEST)) await manifest;
    if (url.includes("/data/strings/")) await strings;
    return answer(input, init);
  });
  const picker = page.getByRole("button", {
    name: en.region.switch.replace("{{name}}", "Fixture Land"),
  });
  const registry = AtomRegistry.make({
    initialValues: [
      [
        seedAtom,
        {
          region: "fixture-land",
          regionName: "Fixture Land",
          page: {
            path: "/fixture-land",
            head: { title: "", description: "", lang: "en", alternates: [], jsonLd: [] },
          },
        },
      ],
    ],
  });
  await openApp("/fixture-land", registry);
  await expect.element(page.getByText(en.region.loading)).toBeVisible();
  await expect.element(picker).toBeVisible();
  await expect.element(page.getByRole("link", { name: en.nav.worldMap })).toBeVisible();
  releaseManifest();
  await expect.element(map()).toBeVisible();
  await expect.element(picker).toBeVisible();
  releaseStrings();
  await settled();
  await expect.element(picker).toBeVisible();
});

test("a retry that fails shows the failed load", async () => {
  const spy = serve(FILES, { [MANIFEST]: 500 });
  await openApp("/fixture-land", failedBefore(DEFECT));
  await expect.element(failedHeading()).toBeVisible();
  // the retry's request and the data service's own retry of it
  expect(requestsFor(spy, MANIFEST)).toBe(2);
});

test("a retry that fails without a typed error shows the failed load, not the loading state forever", async () => {
  await openApp("/fixture-land", failedBefore(DEFECT, DYING));
  await expect.element(failedHeading()).toBeVisible();
  expect(page.getByText(en.region.loading).query()).toBeNull();
});

test("a retry that succeeds shows the region", async () => {
  await openApp("/fixture-land", failedBefore(DEFECT));
  await expect.element(page.getByRole("heading", { level: 2, name: "Fixture Land" })).toBeVisible();
  expect(failedHeading().query()).toBeNull();
});

test("while the home page asks again for a failed entry manifest it shows neither the old failure nor the list", async () => {
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(() => new Promise<Response>(() => {}));
  const registry = AtomRegistry.make({
    initialValues: [[entryAtom, AsyncResult.failure(DEFECT), { skipInitialRun: true }]],
  });
  await openApp("/", registry);
  await expect.poll(() => spy.mock.calls.length).toBeGreaterThan(0);
  await settled();
  expect(page.getByText(en.home.noData).query()).toBeNull();
  // The list form would flash before the world view.
  expect(page.getByText(en.home.intro).query()).toBeNull();
});
